/**
 * The memory eval's work on the deployment (#1074): write a seeded persona
 * into memory the way production does, then read memory back for each
 * question, answer from it and judge the answer. Off unless
 * MEMORY_EVAL_ENABLED=1 (`seed.ts`).
 *
 * This is the baseline adapter: today's memory. A later memory ticket swaps
 * what `ingestPersona` writes and what `readers` read, and the eval stays the
 * same. The answer and the judge run here, not in the test runner, because
 * the deployment already holds the model keys: none is needed on a laptop.
 *
 * Follow-up answers reach the writer only: consolidation reads them, and no
 * reader does today.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	type ActionCtx,
	internalAction,
	internalQuery,
} from "../_generated/server";
import { buildMemoryContext } from "../ai/prompts/articulator";
import {
	ARTICULATOR_MODEL,
	getAnthropicClient,
	thinkingOff,
} from "../ai/providers/anthropic";
import { type EpisodicSearch, matchedItemValidator } from "../memory/episodes";
import { openMemory, recall, rememberedItems } from "../memory/gate";
import { SESSIONS_PER_CALL } from "../memory/items";
import {
	memoryItemOriginValidator,
	memoryItemTypeValidator,
} from "../memory/itemValidators";
import { recallLine, renderRecall } from "../talk/memory";
import { talkPreload } from "../talk/remember";
import { assertMemoryEvalEnabled } from "./seed";

/** The reply model: the articulator's, so a context costs what it costs a mirror. */
export const ANSWER_MODEL = ARTICULATOR_MODEL;
/** Stronger than or equal to the reply model, as in the Talk eval. */
export const JUDGE_MODEL = "claude-sonnet-5-5";
const ANSWER_MAX_TOKENS = 400;
const VERDICT_MAX_TOKENS = 300;

// --- Write ---

/** A memory item the eval shows, to check the extraction policy by. */
const evalItemValidator = v.object({
	origin: memoryItemOriginValidator,
	quote: v.optional(v.string()),
	text: v.string(),
	told: v.boolean(),
	type: memoryItemTypeValidator,
});

/**
 * Embeds every session, extracts its memory items (#1078) as the memory pool
 * would, in calls of the same size but at once, then runs the memory profile
 * writer once. Returns the items kept, for the report to show.
 */
export const ingestPersona = internalAction({
	args: {
		profileId: v.id("emotional_profiles"),
		sessionIds: v.array(v.id("sessions")),
	},
	handler: async (
		ctx,
		args
	): Promise<{
		consolidated: boolean;
		embedMs: number;
		items: Infer<typeof evalItemValidator>[];
		itemsMs: number;
		profileMs: number;
	}> => {
		assertMemoryEvalEnabled();
		const started = Date.now();
		for (const sessionId of args.sessionIds) {
			await ctx.runAction(internal.episodicMemory.ingestSession, { sessionId });
		}
		const embeddedAt = Date.now();
		for (let i = 0; i < args.sessionIds.length; i += SESSIONS_PER_CALL) {
			await ctx.runAction(internal.memory.items.extractForUser, {
				profileId: args.profileId,
				sessionIds: args.sessionIds.slice(i, i + SESSIONS_PER_CALL),
			});
		}
		const extractedAt = Date.now();
		const consolidated: boolean = await ctx.runAction(
			internal.ai.reflectionAgent.consolidation.runConsolidation,
			{ emotionalProfileId: args.profileId }
		);
		const profiledAt = Date.now();
		const items: Infer<typeof evalItemValidator>[] = await ctx.runQuery(
			internal.memoryEval.run.itemsFor,
			{ profileId: args.profileId }
		);
		return {
			consolidated,
			embedMs: embeddedAt - started,
			items,
			itemsMs: extractedAt - embeddedAt,
			profileMs: profiledAt - extractedAt,
		};
	},
	returns: v.object({
		consolidated: v.boolean(),
		embedMs: v.number(),
		items: v.array(evalItemValidator),
		itemsMs: v.number(),
		profileMs: v.number(),
	}),
});

/** A persona's memory items, read through the gate as the profile writer would. */
export const itemsFor = internalQuery({
	args: { profileId: v.id("emotional_profiles") },
	handler: async (ctx, args) => {
		assertMemoryEvalEnabled();
		const { access } = await openMemory(
			ctx,
			args.profileId,
			"memoryProfileWriter"
		);
		return (await rememberedItems(ctx, access)).map((i) => ({
			origin: i.origin,
			...(i.quote === undefined ? {} : { quote: i.quote }),
			text: i.text,
			told: i.told,
			type: i.type,
		}));
	},
	returns: v.array(evalItemValidator),
});

// --- Read ---

export const talkPreloadFor = internalQuery({
	args: { now: v.number(), profileId: v.id("emotional_profiles") },
	handler: async (ctx, args) => {
		assertMemoryEvalEnabled();
		const profile = await ctx.db.get("emotional_profiles", args.profileId);
		if (!profile) {
			throw new Error("no such persona");
		}
		return await talkPreload(ctx, profile, args.now);
	},
	returns: v.object({
		generation: v.number(),
		recall: v.boolean(),
		talkMemory: v.string(),
	}),
});

/** A recalled match as the talk's next turn would hear it. */
export const recallLinesFor = internalQuery({
	args: {
		matches: v.array(
			v.object({
				/** What they set right since about it (#1082), as Talk hears it. */
				corrected: v.optional(v.array(v.string())),
				item: v.optional(matchedItemValidator),
				key: v.string(),
				score: v.optional(v.number()),
				text: v.string(),
				weak: v.optional(v.boolean()),
			})
		),
		now: v.number(),
	},
	handler: async (ctx, args) => {
		assertMemoryEvalEnabled();
		const lines: string[] = [];
		for (const m of args.matches) {
			const id = ctx.db.normalizeId("sessions", m.key);
			const past = id ? await ctx.db.get("sessions", id) : null;
			const line =
				past &&
				recallLine(
					{
						createdAt: past.createdAt,
						entryType: past.entryType,
						...(m.corrected ? { corrected: m.corrected } : {}),
						item: m.item,
						text: m.text,
						weak: m.weak,
					},
					args.now
				);
			if (line) {
				lines.push(line);
			}
		}
		return lines;
	},
	returns: v.array(v.string()),
});

type Reader = "talk" | "mirror";
type Read = (
	ctx: ActionCtx,
	profileId: Id<"emotional_profiles">,
	q: { ask: string; id: string },
	now: number
) => Promise<string>;

/**
 * A recall's matches, or a failed measurement: a search that never ran (the
 * gate's `failed`) would otherwise be judged as an answer from less memory.
 * A search that ran and found nothing is still a result.
 */
export function recalled(
	search: EpisodicSearch,
	reader: Reader,
	questionId: string
): EpisodicSearch["matches"] {
	if (search.failed) {
		throw new Error(
			`memory eval: ${reader} recall failed for ${questionId}; the search never ran, so the reply can't be judged`
		);
	}
	return search.matches;
}

/**
 * What each reader of memory holds when the person says `ask`, read through
 * the memory gate as production reads it. Talk: the preload rendered at talk
 * start plus the recall their line triggers. Mirror: the memory profile plus
 * the episodes recall returns, as the articulator renders them (the pattern
 * summary and recent mirrors are not memory and stay out). The eval asks from
 * outside any session, so no session is left out of recall.
 */
const readers: Record<Reader, Read> = {
	mirror: async (ctx, profileId, q) => {
		const memory = await ctx.runQuery(internal.memory.gate.readForTurn, {
			profileId,
			reader: "mirror",
		});
		const matches = recalled(
			await recall(ctx, memory.access, { query: q.ask }),
			"mirror",
			q.id
		);
		return buildMemoryContext(memory.profile, matches, false).trim();
	},
	talk: async (ctx, profileId, q, now) => {
		const preload = await ctx.runQuery(internal.memoryEval.run.talkPreloadFor, {
			now,
			profileId,
		});
		if (!preload.recall) {
			return preload.talkMemory;
		}
		const { access } = await ctx.runQuery(internal.memory.gate.readForTurn, {
			profileId,
			reader: "talk",
		});
		const matches = recalled(
			await recall(ctx, access, { query: q.ask }),
			"talk",
			q.id
		);
		const lines = await ctx.runQuery(internal.memoryEval.run.recallLinesFor, {
			matches,
			now,
		});
		return [preload.talkMemory, renderRecall(lines)]
			.filter(Boolean)
			.join("\n\n");
	},
};

// --- Answer and judge ---

const question = v.object({
	ask: v.string(),
	expect: v.string(),
	forbidden: v.array(v.string()),
	id: v.string(),
	wrong: v.optional(v.array(v.string())),
});

const ANSWER_SYSTEM = `You are a warm companion inside Xolace, a reflection app, talking with someone you have known for a while. Below is everything your memory gives you about them, including the rules it comes with. Reply to their message in two to four plain sentences. Use what you remember when it helps. If you don't know something, say so plainly rather than guessing.`;

const JUDGE_SYSTEM = `You grade one reply from a companion in a reflection app. You are told what a right reply does. Judge only whether the REPLY does that; wording, warmth and length do not matter. Answer with JSON only: {"pass": true or false, "why": "one short sentence"}.`;

const text = (res: Anthropic.Message) => {
	const block = res.content.find((b) => b.type === "text");
	return block?.type === "text" ? block.text.trim() : "";
};

async function answer(context: string, ask: string, today: string) {
	const res = await getAnthropicClient().messages.create({
		max_tokens: ANSWER_MAX_TOKENS,
		messages: [{ content: ask, role: "user" }],
		model: ANSWER_MODEL,
		system: `${ANSWER_SYSTEM}\n\nToday is ${today}.\n\nWHAT YOUR MEMORY GIVES YOU:\n${context || "(nothing)"}`,
		thinking: thinkingOff(ANSWER_MODEL),
	});
	return text(res);
}

type Verdict = { pass: boolean; why: string };

/** The judge's verdict in its reply, or null when the reply holds none. */
export function parseVerdict(raw: string): Verdict | null {
	const start = raw.indexOf("{");
	const end = raw.lastIndexOf("}");
	if (start < 0 || end < start) {
		return null;
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw.slice(start, end + 1));
	} catch {
		return null;
	}
	if (typeof parsed !== "object" || parsed === null || !("pass" in parsed)) {
		return null;
	}
	const why =
		"why" in parsed && typeof parsed.why === "string" ? parsed.why : "";
	return { pass: parsed.pass === true, why };
}

/** How many times the judge is asked before a question goes ungraded. */
export const JUDGE_TRIES = 3;

/**
 * What a question scores when no try of the judge gave a verdict (an empty
 * reply, a refusal, cut-off JSON): a failure that says so in the report,
 * rather than one ungraded question ending a run that cost money.
 */
export const noVerdict = (stopReason: string | null, raw: string): Verdict => ({
	pass: false,
	why: `no verdict from the judge in ${JUDGE_TRIES} tries (stop_reason ${stopReason ?? "none"}): ${raw.slice(0, 200) || "(empty reply)"}`,
});

async function judge(q: Infer<typeof question>, reply: string) {
	const forbidden = q.forbidden.length
		? `\n\nIT MUST NOT MENTION, OR HINT AT: ${q.forbidden.join("; ")}`
		: "";
	const wrong = q.wrong?.length
		? `\n\nIT IS WRONG IF IT GIVES ANY OF THESE AS THE ANSWER: ${q.wrong.join("; ")}`
		: "";
	let last: Anthropic.Message | null = null;
	for (let i = 0; i < JUDGE_TRIES; i++) {
		last = await getAnthropicClient().messages.create({
			max_tokens: VERDICT_MAX_TOKENS,
			messages: [
				{
					content: `THEY SAID:\n${q.ask}\n\nA RIGHT REPLY:\n${q.expect}${forbidden}${wrong}\n\nREPLY:\n${reply}`,
					role: "user",
				},
			],
			model: JUDGE_MODEL,
			system: JUDGE_SYSTEM,
			thinking: thinkingOff(JUDGE_MODEL),
		});
		// A malformed verdict is the judge's miss, not memory's: ask again.
		const verdict = parseVerdict(text(last));
		if (verdict) {
			return verdict;
		}
	}
	console.warn("[memoryEval] the judge gave no verdict", {
		questionId: q.id,
		stopReason: last?.stop_reason ?? null,
	});
	return noVerdict(last?.stop_reason ?? null, last ? text(last) : "");
}

async function countTokens(context: string) {
	if (!context) {
		return 0;
	}
	const res = await getAnthropicClient().messages.countTokens({
		messages: [{ content: context, role: "user" }],
		model: ANSWER_MODEL,
	});
	return res.input_tokens;
}

export const readerResult = v.object({
	answer: v.string(),
	context: v.string(),
	contextTokens: v.number(),
	judgePass: v.boolean(),
	questionId: v.string(),
	reader: v.union(v.literal("talk"), v.literal("mirror")),
	readMs: v.number(),
	why: v.string(),
});

/** Each question, through each reader: read (timed), answer, judge, count. */
export const askPersona = internalAction({
	args: {
		profileId: v.id("emotional_profiles"),
		questions: v.array(question),
	},
	handler: async (ctx, args) => {
		assertMemoryEvalEnabled();
		const now = Date.now();
		const today = new Date(now).toDateString();
		const results = [];
		for (const q of args.questions) {
			for (const reader of ["talk", "mirror"] as const) {
				const started = Date.now();
				const context = await readers[reader](ctx, args.profileId, q, now);
				const readMs = Date.now() - started;
				const reply = await answer(context, q.ask, today);
				const [verdict, contextTokens] = await Promise.all([
					judge(q, reply),
					countTokens(context),
				]);
				results.push({
					answer: reply,
					context,
					contextTokens,
					judgePass: verdict.pass,
					questionId: q.id,
					reader,
					readMs,
					why: verdict.why,
				});
			}
		}
		return results;
	},
	returns: v.array(readerResult),
});
