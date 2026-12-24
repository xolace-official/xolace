import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { writeAnchorQuestion } from "../ai/followUpCard";
import {
	type AnchorQuestionContext,
	buildEventQuestionPrompt,
	buildToldItemQuestionPrompt,
	buildToolQuestionPrompt,
} from "../ai/prompts/followUpCardWriter";
import {
	extractTextFromResponse,
	FOLLOW_UP_CARD_MODEL,
} from "../ai/providers/anthropic";
import { triedQuestion } from "../kits/triedWords";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { recordAnthropicCall } from "../memory/costLedger";
import { dayInWords } from "../memory/eventPolicy";
import {
	type AnchoringCard,
	anchoredEvent,
	anchoredEventDay,
	anchoredMoment,
	anchoredToldItem,
	anchoredTool,
	eventToldIn,
	type MemoryAccess,
	memoryAccess,
	openMemory,
	toldItemIn,
	toolToldIn,
} from "../memory/gate";
import {
	type Anchor,
	type AnchorVersion,
	anchorOf,
	cardTextOf,
	type MemoryAnchorKind,
	memoryAnchorKindValidator,
	withoutMove,
} from "./anchors";
import { anchorVersion } from "./eventVersion";
import { planEventNudge } from "./nudgePlan";

const MAX_QUESTION_CHARS = 200;

const EVENT_QUESTIONS_MAX_TOKENS = 200;

const CARDS_PER_SESSION = 5;

interface Questions {
	after?: string;
	question: string;
}

interface AnchorRung {
	day?: (
		ctx: QueryCtx,
		item: Doc<"memory_items">,
		card: AnchoringCard
	) => Promise<string | null>;
	held: (
		ctx: QueryCtx,
		access: MemoryAccess,
		itemId: Id<"memory_items">,
		now: number
	) => Promise<Doc<"memory_items"> | null>;
	kind: MemoryAnchorKind;
	maxTokens?: number;
	pick: (
		ctx: QueryCtx,
		access: MemoryAccess,
		session: Doc<"sessions">,
		now: number,
		card: AnchoringCard
	) => Promise<Doc<"memory_items"> | null>;
	prompt: (ctx: AnchorQuestionContext) => { system: string; user: string };
	read: (reply: string) => Questions | null;
}

function usable(text: string | undefined): string | null {
	const question = text?.trim().replace(/^["']|["']$/g, "");
	return question && question.length <= MAX_QUESTION_CHARS ? question : null;
}

const oneQuestion = (reply: string): Questions | null => {
	const question = usable(reply);
	return question ? { question } : null;
};

function beforeAndAfter(reply: string): Questions | null {
	const line = (label: string) =>
		usable(new RegExp(`^[ \\t]*${label}:[ \\t]*(.*)$`, "im").exec(reply)?.[1]);
	const question = line("Before");
	const after = line("After");
	return question && after ? { after, question } : null;
}

const ANCHOR_RUNGS: readonly AnchorRung[] = [
	{
		day: anchoredEventDay,
		held: anchoredEvent,
		kind: "event",
		maxTokens: EVENT_QUESTIONS_MAX_TOKENS,
		pick: eventToldIn,
		prompt: buildEventQuestionPrompt,
		read: beforeAndAfter,
	},
	{
		held: anchoredTool,
		kind: "tool",
		pick: toolToldIn,
		prompt: buildToolQuestionPrompt,
		read: oneQuestion,
	},
	{
		held: anchoredToldItem,
		kind: "told_item",
		pick: toldItemIn,
		prompt: buildToldItemQuestionPrompt,
		read: oneQuestion,
	},
];

const rungOf = (kind: MemoryAnchorKind) =>
	ANCHOR_RUNGS.find((r) => r.kind === kind);

async function rewritable(
	ctx: QueryCtx,
	card: Doc<"follow_up_cards">
): Promise<boolean> {
	if (
		card.status !== "pending" ||
		card.tier === "acute" ||
		card.anchorKind !== undefined
	) {
		return false;
	}
	const nudged = await ctx.db
		.query("outreach")
		.withIndex("by_follow_up", (q) => q.eq("followUpId", card._id))
		.first();
	return nudged === null;
}

async function rewritableCard(
	ctx: QueryCtx,
	sessionId: Id<"sessions">
): Promise<Doc<"follow_up_cards"> | null> {
	const cards = await ctx.db
		.query("follow_up_cards")
		.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
		.take(CARDS_PER_SESSION);
	for (const card of cards) {
		if (await rewritable(ctx, card)) {
			return card;
		}
	}
	return null;
}

export async function queueRewrite(
	ctx: MutationCtx,
	sessionId: Id<"sessions">
): Promise<void> {
	if (await rewritableCard(ctx, sessionId)) {
		await ctx.scheduler.runAfter(0, internal.followUps.rewrite.rewrite, {
			sessionId,
		});
	}
}

const rewriteInputValidator = v.object({
	cardId: v.id("follow_up_cards"),
	date: v.optional(v.string()),
	item: v.string(),
	itemId: v.id("memory_items"),
	kind: memoryAnchorKindValidator,
	memoryProfile: v.union(v.string(), v.null()),
	mirrorText: v.union(v.string(), v.null()),
	profileId: v.id("emotional_profiles"),
	quote: v.union(v.string(), v.null()),
});

export const rewriteInput = internalQuery({
	args: { now: queryNowArg, sessionId: v.id("sessions") },
	handler: async (ctx, { sessionId, ...args }) => {
		const card = await rewritableCard(ctx, sessionId);
		const session = await ctx.db.get("sessions", sessionId);
		if (!(card && session)) {
			return null;
		}
		const now = clientNow(args.now);
		const memory = await openMemory(
			ctx,
			card.emotionalProfileId,
			"followUp",
			now
		);
		let picked: {
			date: string | null;
			item: Doc<"memory_items">;
			kind: MemoryAnchorKind;
		} | null = null;
		for (const rung of ANCHOR_RUNGS) {
			const item = await rung.pick(ctx, memory.access, session, now, card);
			if (item) {
				const date = rung.day ? await rung.day(ctx, item, card) : null;
				picked = { date, item, kind: rung.kind };
				break;
			}
		}
		if (!picked) {
			return null;
		}
		return {
			cardId: card._id,
			...(picked.date ? { date: picked.date } : {}),
			item: picked.item.text,
			itemId: picked.item._id,
			kind: picked.kind,
			memoryProfile: memory.profile,
			mirrorText:
				session.confirmationState === "gave_up"
					? null
					: (session.mirrorText ?? null),
			profileId: card.emotionalProfileId,
			quote: picked.item.quote ?? null,
		};
	},
	returns: v.union(rewriteInputValidator, v.null()),
});

export const rewrite = internalAction({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, { sessionId }) => {
		const input = await ctx.runQuery(internal.followUps.rewrite.rewriteInput, {
			now: Date.now(),
			sessionId,
		});
		const rung = input && rungOf(input.kind);
		if (!(input && rung)) {
			return null;
		}
		let questions: Questions | null;
		try {
			const startedAt = Date.now();
			const response = await writeAnchorQuestion(
				rung.prompt({
					...input,
					day: input.date ? dayInWords(input.date) : null,
				}),
				rung.maxTokens
			);
			await recordAnthropicCall(ctx, {
				feature: "follow_up_anchor",
				model: FOLLOW_UP_CARD_MODEL,
				profileId: input.profileId,
				response,
				startedAt,
			});
			questions = rung.read(extractTextFromResponse(response));
		} catch (err) {
			console.error("[followUpRewrite] writer failed; first text stands", {
				message: err instanceof Error ? err.message : String(err),
				sessionId,
			});
			return null;
		}
		if (!questions) {
			return null;
		}
		await ctx.runMutation(internal.followUps.rewrite.anchorOnItem, {
			cardId: input.cardId,
			itemId: input.itemId,
			kind: input.kind,
			question: questions.question,
			...(questions.after ? { questionAfter: questions.after } : {}),
		});
		return null;
	},
	returns: v.null(),
});

export const anchorOnItem = internalMutation({
	args: {
		cardId: v.id("follow_up_cards"),
		itemId: v.id("memory_items"),
		kind: memoryAnchorKindValidator,
		question: v.string(),
		questionAfter: v.optional(v.string()),
	},
	handler: async (ctx, { cardId, itemId, kind, question, questionAfter }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		const rung = rungOf(kind);
		if (!(card && rung && (await rewritable(ctx, card)))) {
			return null;
		}
		const access = await memoryAccess(ctx, card.emotionalProfileId, "followUp");
		const item = await rung.held(ctx, access, itemId, Date.now());
		if (!item || item._id !== itemId) {
			return null;
		}
		let date: string | null = null;
		if (rung.day) {
			date = await rung.day(ctx, item, card);
			if (!(date && questionAfter)) {
				return null;
			}
		}
		await ctx.db.patch("follow_up_cards", cardId, {
			anchorItemId: itemId,
			anchorKind: kind,
			anchorQuestion: question,
			...(date ? { anchorDate: date, anchorQuestionAfter: questionAfter } : {}),
		});
		if (date) {
			await planEventNudge(ctx, card, date);
		}
		return null;
	},
	returns: v.null(),
});

export async function heldAnchor(
	ctx: QueryCtx,
	card: Pick<
		Doc<"follow_up_cards">,
		| "anchorDate"
		| "anchorItemId"
		| "anchorKind"
		| "anchorQuestion"
		| "anchorQuestionAfter"
		| "cardText"
		| "checkInKind"
		| "emotionalProfileId"
		| "stressExperiment"
		| "tier"
	>,
	now: number,
	version: AnchorVersion = "before"
): Promise<Anchor> {
	return (await heldAnchorWithItem(ctx, card, now, version)).anchor;
}

export async function heldAnchorWithItem(
	ctx: QueryCtx,
	card: Parameters<typeof heldAnchor>[1],
	now: number,
	version: AnchorVersion = "before"
): Promise<{ anchor: Anchor; item: Doc<"memory_items"> | null }> {
	const kind = card.anchorKind;
	if (kind && kind !== "mirror" && card.anchorItemId) {
		// A moment check-in's card asks about the moment itself (#1249).
		const moment = card.checkInKind === "moment";
		const held = moment ? anchoredMoment : rungOf(kind)?.held;
		const access = await memoryAccess(ctx, card.emotionalProfileId, "followUp");
		const item = held && (await held(ctx, access, card.anchorItemId, now));
		if (item && card.stressExperiment) {
			// Whichever version it's now in: they tried the item, not its words.
			return {
				anchor: {
					...anchorOf(card, version),
					question: await triedQuestion(ctx, item),
				},
				item,
			};
		}
		if (item?._id === card.anchorItemId) {
			const anchor = anchorOf(card, version);
			return {
				anchor:
					moment || item.event?.recurs === "yearly"
						? withoutMove(anchor)
						: anchor,
				item,
			};
		}
	}
	return { anchor: anchorOf({ ...card, anchorKind: undefined }), item: null };
}

export async function heldCardText(
	ctx: QueryCtx,
	card: Parameters<typeof heldAnchor>[1],
	now: number
): Promise<string> {
	const version = await anchorVersion(ctx, card, now);
	const anchor = await heldAnchor(ctx, card, now, version);
	return anchor.kind === "mirror" ? card.cardText : cardTextOf(card, version);
}
