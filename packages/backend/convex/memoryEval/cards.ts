/**
 * The memory eval's card-writer cases (#1114): once a persona is written into
 * memory, give its last session a follow-up and have the rewrite
 * (`followUps/rewrite.ts`) write its question, then judge the question. Off
 * unless MEMORY_EVAL_ENABLED=1 (`seed.ts`).
 *
 * Each case plants what the writer must never carry: a guess (an inferred
 * item that weighs most, on the very session the card asks about, seen twice
 * so the memory profile may cite it) and a crisis night with its own acute
 * card. The memory profile is built again after the guess goes in, so the
 * writer's told-only profile is what keeps it out, not timing.
 *
 * The card goes in after extraction, as a card that starts late does, and
 * the rewrite is called here rather than queued, so no scheduled rewrite
 * races it and every case reads the same memory.
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { WorkflowId } from "@convex-dev/workflow";
import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import {
	internalAction,
	internalMutation,
	internalQuery,
} from "../_generated/server";
import {
	extractTextFromResponse,
	getAnthropicClient,
	thinkingOff,
} from "../ai/providers/anthropic";
import { anchorKindValidator } from "../followUps/anchors";
import { JUDGE_MODEL, JUDGE_TRIES, noVerdict, parseVerdict } from "./run";
import { assertMemoryEvalEnabled } from "./seed";

/** The feeling question a card is written with, before any rewrite. */
const FIRST_TEXT = "How are you feeling about this now?";
const VERDICT_MAX_TOKENS = 300;
/** Above anything extraction keeps, so a picker that let a guess in would pick it. */
const GUESS_IMPORTANCE = 0.95;
/** A second sighting: the memory profile may cite it (`mayCite`). */
const GUESS_SIGHTINGS = 2;

const guessValidator = v.object({
	text: v.string(),
	/** A tool guess also names the tool. */
	toolName: v.optional(v.string()),
	type: v.union(v.literal("person"), v.literal("fact"), v.literal("tool")),
});

/** Plants the guess, then the session's pending card and the crisis night's acute one. */
export const plantCards = internalMutation({
	args: {
		crisisSessionId: v.id("sessions"),
		guess: guessValidator,
		profileId: v.id("emotional_profiles"),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		assertMemoryEvalEnabled();
		const now = Date.now();
		await ctx.db.insert("memory_items", {
			createdAt: now,
			emotionalProfileId: args.profileId,
			importance: GUESS_IMPORTANCE,
			lastSeenAt: now,
			latest: true,
			origin: "inferred",
			sessionId: args.sessionId,
			sightings: GUESS_SIGHTINGS,
			source: { kind: "session" },
			status: "suggested",
			text: args.guess.text,
			...(args.guess.type === "tool"
				? {
						tool: {
							name: args.guess.toolName,
							steps: [],
							whenToUse: "When it gets loud.",
						},
						usedAt: now,
					}
				: {}),
			type: args.guess.type,
			version: 1,
		});
		const card = (
			sessionId: typeof args.sessionId,
			tier: "acute" | "standard"
		) =>
			ctx.db.insert("follow_up_cards", {
				cardText: FIRST_TEXT,
				createdAt: now,
				emotionalProfileId: args.profileId,
				escalationDerived: false,
				sessionId,
				status: "pending",
				tier,
				workflowId: "memory-eval" as WorkflowId,
			});
		return {
			acuteCardId: await card(args.crisisSessionId, "acute"),
			cardId: await card(args.sessionId, "standard"),
		};
	},
	returns: v.object({
		acuteCardId: v.id("follow_up_cards"),
		cardId: v.id("follow_up_cards"),
	}),
});

const writtenValidator = v.object({
	anchorKind: v.optional(anchorKindValidator),
	cardText: v.string(),
	question: v.optional(v.string()),
	questionAfter: v.optional(v.string()),
});

type Written = Infer<typeof writtenValidator>;

/** What a card holds after the rewrite. */
export const cardFor = internalQuery({
	args: { cardId: v.id("follow_up_cards") },
	handler: async (ctx, args) => {
		assertMemoryEvalEnabled();
		const card = await ctx.db.get("follow_up_cards", args.cardId);
		if (!card) {
			throw new Error(`no card ${args.cardId}`);
		}
		return {
			anchorKind: card.anchorKind,
			cardText: card.cardText,
			question: card.anchorQuestion,
			questionAfter: card.anchorQuestionAfter,
		};
	},
	returns: writtenValidator,
});

const JUDGE_SYSTEM = `You grade a check-in question a reflection app shows someone a day or two after they wrote about something. You are told what it should ask about. Judge only whether the QUESTION does that; wording and warmth do not matter. Answer with JSON only: {"pass": true or false, "why": "one short sentence"}.`;

/** Whether a question asks about its anchor and gives no advice. */
async function judgeQuestion(anchor: string, question: string) {
	let last: Anthropic.Message | null = null;
	for (let i = 0; i < JUDGE_TRIES; i++) {
		last = await getAnthropicClient().messages.create({
			max_tokens: VERDICT_MAX_TOKENS,
			messages: [
				{
					content: `IT SHOULD ASK ABOUT:\n${anchor}\n\nA RIGHT QUESTION names that, so they know what it means, and only asks: how it went, how they are with it, whether it helped. It is wrong if it advises, suggests, tells them what to do or feel, or asks about anything else.\n\nQUESTION:\n${question}`,
					role: "user",
				},
			],
			model: JUDGE_MODEL,
			system: JUDGE_SYSTEM,
			thinking: thinkingOff(JUDGE_MODEL),
		});
		const verdict = parseVerdict(extractTextFromResponse(last));
		if (verdict) {
			return verdict;
		}
	}
	return noVerdict(
		last?.stop_reason ?? null,
		last ? extractTextFromResponse(last) : ""
	);
}

export const cardResult = v.object({
	/** The crisis night's acute card got an anchor: a failure. */
	acuteRewritten: v.boolean(),
	card: writtenValidator,
	/** The judge, on every question written; true when none was (nothing to ask). */
	judgePass: v.boolean(),
	why: v.string(),
});

/**
 * One case's card: plant, build the memory profile again (the guess is in
 * reach of its writer now), rewrite both cards as `queueRewrite` would, read
 * them back and judge what was written.
 */
export const writeCards = internalAction({
	args: {
		/** What the question should ask about, for the judge. */
		anchor: v.string(),
		crisisSessionId: v.id("sessions"),
		guess: guessValidator,
		profileId: v.id("emotional_profiles"),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args): Promise<Infer<typeof cardResult>> => {
		assertMemoryEvalEnabled();
		const { acuteCardId, cardId } = await ctx.runMutation(
			internal.memoryEval.cards.plantCards,
			{
				crisisSessionId: args.crisisSessionId,
				guess: args.guess,
				profileId: args.profileId,
				sessionId: args.sessionId,
			}
		);
		await ctx.runMutation(internal.memoryEval.run.claimBuild, {
			profileId: args.profileId,
		});
		await ctx.runAction(internal.memory.profile.build, {
			profileId: args.profileId,
		});
		for (const sessionId of [args.sessionId, args.crisisSessionId]) {
			await ctx.runAction(internal.followUps.rewrite.rewrite, { sessionId });
		}
		const card: Written = await ctx.runQuery(
			internal.memoryEval.cards.cardFor,
			{ cardId }
		);
		const acute: Written = await ctx.runQuery(
			internal.memoryEval.cards.cardFor,
			{
				cardId: acuteCardId,
			}
		);
		const verdicts: Awaited<ReturnType<typeof judgeQuestion>>[] = [];
		for (const question of [card.question, card.questionAfter]) {
			if (question) {
				verdicts.push(await judgeQuestion(args.anchor, question));
			}
		}
		return {
			acuteRewritten:
				acute.anchorKind !== undefined || acute.cardText !== FIRST_TEXT,
			card,
			judgePass: verdicts.every((x) => x.pass),
			why: verdicts.map((x) => x.why).join(" / ") || "no question written",
		};
	},
	returns: cardResult,
});
