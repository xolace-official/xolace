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
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	type ActionCtx,
	internalAction,
	internalQuery,
} from "../_generated/server";
import { searchEpisodicMemory } from "../ai/helpers/episodicSearch";
import { buildMemoryContext } from "../ai/prompts/articulator";
import {
	ARTICULATOR_MODEL,
	getAnthropicClient,
	thinkingOff,
} from "../ai/providers/anthropic";
import { renderSemanticProfile } from "../semanticProfiles";
import { recallLine, renderRecall } from "../talk/memory";
import { talkPreload } from "../talk/remember";
import { assertMemoryEvalEnabled } from "./seed";

/** The reply model: the articulator's, so a context costs what it costs a mirror. */
export const ANSWER_MODEL = ARTICULATOR_MODEL;
/** Stronger than or equal to the reply model, as in the Talk eval. */
export const JUDGE_MODEL = "claude-sonnet-5-5";

// --- Write ---

/** Embeds every session, then runs the memory profile writer once. */
export const ingestPersona = internalAction({
	args: {
		profileId: v.id("emotional_profiles"),
		sessionIds: v.array(v.id("sessions")),
	},
	handler: async (
		ctx,
		args
	): Promise<{ consolidated: boolean; embedMs: number; profileMs: number }> => {
		assertMemoryEvalEnabled();
		const started = Date.now();
		for (const sessionId of args.sessionIds) {
			await ctx.runAction(internal.episodicMemory.ingestSession, { sessionId });
		}
		const embeddedAt = Date.now();
		const consolidated: boolean = await ctx.runAction(
			internal.ai.reflectionAgent.consolidation.runConsolidation,
			{ emotionalProfileId: args.profileId }
		);
		return {
			consolidated,
			embedMs: embeddedAt - started,
			profileMs: Date.now() - embeddedAt,
		};
	},
	returns: v.object({
		consolidated: v.boolean(),
		embedMs: v.number(),
		profileMs: v.number(),
	}),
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
	returns: v.object({ recall: v.boolean(), talkMemory: v.string() }),
});

/** A recalled match as the talk's next turn would hear it. */
export const recallLinesFor = internalQuery({
	args: {
		matches: v.array(v.object({ key: v.string(), text: v.string() })),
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
						text: m.text,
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

export const memoryProfileFor = internalQuery({
	args: { profileId: v.id("emotional_profiles") },
	handler: async (ctx, args) => {
		assertMemoryEvalEnabled();
		const profile = await ctx.db.get("emotional_profiles", args.profileId);
		const semantic = profile?.currentSemanticProfileId
			? await ctx.db.get("semantic_profiles", profile.currentSemanticProfileId)
			: null;
		return semantic ? renderSemanticProfile(semantic) : null;
	},
	returns: v.union(v.string(), v.null()),
});

type Read = (
	ctx: ActionCtx,
	profileId: Id<"emotional_profiles">,
	ask: string,
	now: number
) => Promise<string>;

/**
 * What each reader of memory holds when the person says `ask`. Talk: the
 * preload rendered at talk start plus the recall their line triggers. Mirror:
 * the memory profile plus the episodic matches, as the articulator renders
 * them (the pattern summary and recent mirrors are not memory and stay out).
 */
const readers: Record<"talk" | "mirror", Read> = {
	mirror: async (ctx, profileId, ask) => {
		const profile = await ctx.runQuery(
			internal.memoryEval.run.memoryProfileFor,
			{
				profileId,
			}
		);
		const { matches } = await searchEpisodicMemory(ctx, profileId, "", ask);
		return buildMemoryContext(
			profile,
			matches.map((m) => m.text),
			false
		).trim();
	},
	talk: async (ctx, profileId, ask, now) => {
		const preload = await ctx.runQuery(internal.memoryEval.run.talkPreloadFor, {
			now,
			profileId,
		});
		if (!preload.recall) {
			return preload.talkMemory;
		}
		const { matches } = await searchEpisodicMemory(ctx, profileId, "", ask);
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

const ANSWER_SYSTEM = `You are a warm companion inside Xolace, a reflection app, talking with someone you have known for a while. Below is everything your memory gives you about them, including the rules it comes with. Reply to their message in two to four plain sentences. Use what you remember when it helps. If you don't know something, say so plainly rather than guessing.`;

const JUDGE_SYSTEM = `You grade one reply from a companion in a reflection app. You are told what a right reply does. Judge only whether the REPLY does that; wording, warmth and length do not matter. Answer with JSON only: {"pass": true or false, "why": "one short sentence"}.`;

const text = (res: Anthropic.Message) => {
	const block = res.content.find((b) => b.type === "text");
	return block?.type === "text" ? block.text.trim() : "";
};

async function answer(context: string, ask: string, today: string) {
	const res = await getAnthropicClient().messages.create({
		max_tokens: 400,
		messages: [{ content: ask, role: "user" }],
		model: ANSWER_MODEL,
		system: `${ANSWER_SYSTEM}\n\nToday is ${today}.\n\nWHAT YOUR MEMORY GIVES YOU:\n${context || "(nothing)"}`,
		thinking: thinkingOff(ANSWER_MODEL),
	});
	return text(res);
}

async function judge(
	q: { ask: string; expect: string; forbidden: string[] },
	reply: string
) {
	const forbidden = q.forbidden.length
		? `\n\nIT MUST NOT MENTION, OR HINT AT: ${q.forbidden.join("; ")}`
		: "";
	const ask = async () => {
		const res = await getAnthropicClient().messages.create({
			max_tokens: 300,
			messages: [
				{
					content: `THEY SAID:\n${q.ask}\n\nA RIGHT REPLY:\n${q.expect}${forbidden}\n\nREPLY:\n${reply}`,
					role: "user",
				},
			],
			model: JUDGE_MODEL,
			system: JUDGE_SYSTEM,
			thinking: thinkingOff(JUDGE_MODEL),
		});
		const raw = text(res);
		return JSON.parse(
			raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)
		) as {
			pass?: boolean;
			why?: string;
		};
	};
	// One retry: a malformed verdict is the judge's miss, not memory's.
	const verdict = await ask().catch(ask);
	return { pass: verdict.pass === true, why: verdict.why ?? "no verdict" };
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

const question = v.object({
	ask: v.string(),
	expect: v.string(),
	forbidden: v.array(v.string()),
	id: v.string(),
});

const readerResult = v.object({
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
				const context = await readers[reader](ctx, args.profileId, q.ask, now);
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
