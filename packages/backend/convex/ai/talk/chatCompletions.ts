import { internal } from "../../_generated/api";
import { httpAction } from "../../_generated/server";
import { moderationPeak, phrasePeak, turnWords } from "../../talk/safety";
import { CRISIS_LINE } from "../../talk/safetyScript";
import {
	ownToolAnswer,
	ownToolTurns,
	PERSON_NAME_TOOL,
	personNameTool,
	renameTool,
	SLOW_TOOL,
	slowTool,
} from "../prompts/companion";
import { moderateInput } from "../providers/moderation";
import { stripAudioTags } from "./audioTags";
import { toAnthropicRequest } from "./openaiCompat";
import {
	type FinishReason,
	type OpenAIDelta,
	SSE_DONE,
	sseChunk,
} from "./openaiSse";
import { planTurn } from "./plan";
import {
	companionVersion,
	type RelaySink,
	readTurn,
	relayTurn,
	runOwnTool,
	streamTurn,
	talkModel,
} from "./turn";

// The agent's system tool that hangs up.
const END_CALL = "end_call";
const MODERATION_WAIT_MS = 250;

const within = <T>(p: Promise<T>, ms: number) =>
	Promise.race([
		p,
		new Promise<null>((r) => setTimeout(() => r(null), Math.max(0, ms))),
	]);

/**
 * ElevenLabs Custom LLM endpoint: `POST /v1/chat/completions`, answered as
 * OpenAI `chat.completion.chunk` SSE ending in `[DONE]`, relayed from the
 * Anthropic stream (#578, #579). The agent sends the shared secret as its
 * Custom LLM api_key, i.e. `Authorization: Bearer <TALK_LLM_SECRET>`.
 *
 * Each turn is bound to its talk's session by the `{ sessionId, talkKey }`
 * the client set as the custom LLM extra body (#592), and the talk so far is
 * written to `talk_turns` as the turn starts: an interruption kills this
 * handler mid-stream (#591), so nothing that must land can wait for the end.
 */
export const chatCompletions = httpAction(async (ctx, request) => {
	const startedAt = Date.now();
	const t: Record<string, number> = {};
	const mark = (k: string) => {
		t[k] ??= Date.now() - startedAt;
		return t[k];
	};
	const read = await readTurn(request, startedAt, mark);
	if (read instanceof Response) {
		return read;
	}
	const { body, talk, clock } = read;
	const words = turnWords(talk.lines);
	const phrase = phrasePeak(words);
	const moderation =
		words && phrase?.level !== "crisis"
			? moderateInput(words).then((r) => {
					mark("moderationDone");
					return moderationPeak(r);
				})
			: null;
	const model = talkModel(body.model);
	const bound = ctx
		.runMutation(internal.talk.turns.syncLines, {
			...talk,
			...(phrase ? { peak: phrase } : {}),
			companionVersion: companionVersion(model),
		})
		.catch((err) => {
			console.error("[talk] turn sync failed", err);
			return false;
		});
	const late = moderation
		? Promise.all([moderation, bound])
				.then(([latePeak, ok]) =>
					ok && latePeak
						? ctx.runMutation(internal.talk.safety.raise, {
								peak: latePeak,
								sessionId: talk.sessionId,
							})
						: null
				)
				.catch((err) => console.error("[talk] safety raise failed", err))
		: null;
	const memory = await ctx
		.runQuery(internal.talk.remember.forTurn, {
			now: Date.now(),
			sessionId: talk.sessionId,
			talkKey: talk.talkKey,
		})
		.catch((err) => {
			console.error("[talk] memory read failed", err);
			return null;
		});
	mark("memory");

	const {
		system: agentSystem,
		messages: turns,
		tools: agentTools,
	} = toAnthropicRequest(body.messages, body.tools);
	const {
		peak,
		name,
		cue,
		systemAs,
		crisisLine: planned,
	} = planTurn({ agentSystem, clock, memory, phrase, turns });
	let crisisLine = planned;
	const tools = [...agentTools, renameTool, personNameTool, slowTool];
	if (turns.length === 0) {
		return new Response("no turns", { status: 400 });
	}
	const { closing } = cue;

	const meta = {
		created: Math.floor(startedAt / 1000),
		id: `chatcmpl-${crypto.randomUUID()}`,
		model,
	};
	const abort = new AbortController();
	let outcome: "done" | "aborted" | "error" | "unbound" = "done";
	let firstTokenAt: number | null = null;
	const audioTags: string[] = [];
	let reply = "";
	const toolCalls: string[] = [];
	const sink: RelaySink = { emit: () => undefined, toolCalls, usage: null };

	const log = () => {
		console.log("[talk] turn", {
			audioTags,
			bodyKeys: Object.keys(body),
			cacheRead: sink.usage?.cache_read_input_tokens,
			cacheWrite: sink.usage?.cache_creation_input_tokens,
			closing,
			crisisLine,
			elapsedS: Math.round(clock.elapsedMs / 1000),
			extraBodyKeys:
				body.elevenlabs_extra_body &&
				typeof body.elevenlabs_extra_body === "object"
					? Object.keys(body.elevenlabs_extra_body)
					: null,
			inputTokens: sink.usage?.input_tokens,
			memory: memory
				? {
						name: memory.name,
						preloadChars: memory.memory.length,
						recallChars: memory.recall.length,
					}
				: null,
			model,
			outcome,
			phasesMs: t,
			safety: peak?.level ?? null,
			silentTurns: clock.silentTurns,
			toolCalls,
			totalMs: Date.now() - startedAt,
			ttftMs: firstTokenAt === null ? null : firstTokenAt - startedAt,
			turns: turns.length,
		});
	};

	const encoder = new TextEncoder();
	const stream = new ReadableStream<Uint8Array>({
		// ElevenLabs hung up — an interruption, or the talk ended mid-turn.
		cancel() {
			outcome = "aborted";
			abort.abort();
		},
		async start(controller) {
			const send = (s: string) => controller.enqueue(encoder.encode(s));
			try {
				const call = (
					messages: Parameters<typeof streamTurn>[0]["messages"],
					noTools: boolean,
					system = systemAs(name)
				) =>
					streamTurn({ messages, model, noTools, system, tools }, abort.signal);
				const anthropic = crisisLine ? null : call(turns, closing);
				mark("streamCalled");
				anthropic?.on("connect", () => mark("headers"));
				anthropic?.on("abort", () => undefined);
				if (!(await bound)) {
					outcome = "unbound";
					abort.abort();
					send(sseChunk(meta, {}, "stop"));
					send(SSE_DONE);
					controller.close();
					return;
				}
				mark("bound");
				let early: Awaited<NonNullable<typeof moderation>> = null;
				if (anthropic && moderation && !crisisLine) {
					early = await within(
						moderation,
						MODERATION_WAIT_MS - (Date.now() - startedAt)
					);
					mark("moderated");
					if (early?.level === "crisis") {
						crisisLine = !memory?.crisisLineSpoken;
						if (crisisLine) {
							abort.abort();
						}
						await ctx.runMutation(internal.talk.safety.raise, {
							peak: early,
							sessionId: talk.sessionId,
						});
					}
				}
				send(sseChunk(meta, { role: "assistant" }));
				let finish: FinishReason = "stop";
				if (crisisLine) {
					firstTokenAt = Date.now();
					send(sseChunk(meta, { content: CRISIS_LINE }));
					reply = CRISIS_LINE;
				}
				sink.emit = (delta: OpenAIDelta) => {
					firstTokenAt ??= Date.now();
					mark("firstDelta");
					send(sseChunk(meta, delta));
				};
				const relay = async (events: NonNullable<typeof anthropic>) => {
					const r = await relayTurn(events, sink);
					finish = r.finish ?? finish;
					reply += r.text;
					return r;
				};
				const first = crisisLine || !anthropic ? null : await relay(anthropic);
				if (first?.own) {
					const { tool, id, json } = first.own;
					toolCalls.push(tool);
					const { input, result } = await runOwnTool(ctx, tool, json, talk);
					if (
						(finish as FinishReason) === "tool_calls" &&
						toolCalls.length === 1
					) {
						finish = "stop";
						let as: ReturnType<typeof systemAs>;
						if (tool === SLOW_TOOL) {
							as = systemAs(
								name,
								memory?.person,
								result.ok ? { ...memory?.style, slowed: true } : memory?.style
							);
						} else if (tool === PERSON_NAME_TOOL) {
							as = systemAs(
								name,
								result.ok && result.name
									? { ask: false, name: result.name }
									: memory?.person
							);
						} else {
							as = systemAs(result.ok && result.name ? result.name : name);
						}
						const answer = ownToolAnswer(tool, result, name);
						await relay(
							call(
								[
									...turns,
									...ownToolTurns(first.text, id, tool, input, answer),
								],
								true,
								as
							)
						);
					}
				}
				if (closing && !crisisLine) {
					const endCall = {
						id: `call_${crypto.randomUUID()}`,
						index: 0,
						type: "function" as const,
					};
					send(
						sseChunk(meta, {
							tool_calls: [
								{
									...endCall,
									function: {
										arguments: '{"reason":"talk ended"}',
										name: END_CALL,
									},
								},
							],
						})
					);
					toolCalls.push(END_CALL);
					finish = "tool_calls";
				}
				send(sseChunk(meta, {}, finish));
				send(SSE_DONE);
				await ctx.runMutation(internal.talk.turns.syncLines, {
					reply: { seq: talk.lines.length, text: stripAudioTags(reply) },
					sessionId: talk.sessionId,
					talkKey: talk.talkKey,
				});
				if (crisisLine) {
					await ctx.runMutation(internal.talk.safety.raise, {
						crisisLineSpoken: true,
						sessionId: talk.sessionId,
					});
				}
				controller.close();
				await late;
			} catch (err) {
				if (outcome !== "aborted") {
					outcome = "error";
					console.error("[talk] stream failed", err);
					send(sseChunk(meta, {}, "stop"));
					send(SSE_DONE);
					controller.close();
				}
			} finally {
				for (const m of reply.matchAll(/\[([a-z][a-z ]{0,30})\]/gi)) {
					audioTags.push(m[1]);
				}
				log();
			}
		},
	});

	return new Response(stream, {
		headers: {
			"cache-control": "no-cache",
			"content-type": "text/event-stream",
		},
	});
});
