import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { creditsAnchoredTool } from "../followUps/anchors";
import { TOOL_LABEL } from "../rag";
import {
	anchoredTool,
	type MemoryAccess,
	memoryAccess,
	toolUsedBetween,
} from "./gate";
import { isTold } from "./itemPolicy";
import type { MemoryItemTool, MemoryItemType } from "./itemValidators";
import { answerCredit, toolWeightAfter } from "./toolOutcomes";

// =============================================================
// TOOLS AND OUTCOMES (#1079, support kit hooks, ADR 0013).
//
// A tool item is something that helps a user: extraction keeps one when they
// say something helped (memory/items.ts), stamped `usedAt` with that session.
// When they answer a follow-up, the tool it anchored on (#1104), else the
// tool used last between the session it asks about and the answer, is
// credited. A tool they said they'd do from an earlier check-in's next step
// (#1108) is marked used then, and the window reaches back to it, for one
// answer within a week. A tool they pick under What helped? (#1109) takes
// that answer's credit off the guess (`creditAgain`). An outcome event links
// the two, and
// the answer moves the tool's weight (memory/toolOutcomes.ts), which recall
// ranks tools by: `recall(..., { tools: true })` ranks them by fit times
// their live weight, since their lane entries are unscaled.
//
// A tool-anchored card credits its `anchorItemId` at its newest version
// (`anchoredTool`). Any other card, a told item's included (#1106), credits
// the tool used last (`usedAt`) since the session it asks about, by the
// response its answer reads as; a told item itself is never credited. One
// `memory_outcome_events` row per card.
//
// An item's `source` is a session, a kit or the user
// (memory/itemValidators.ts); only a session's items go with it in the
// session cascade.
//
// Never for a crisis follow-up, with memory off, or for a tool a reader may
// not see (declined, expired, an old version). Outcome events go with the
// session they asked about or the tool rests on (`purgeSessionOutcomes`),
// and with memory off, the data wipe and account deletion (memory/items.ts).
// =============================================================

/**
 * A tool's entry in the item lane is unscaled: recall ranks tools by their
 * weight as it is now, which every answer moves, and the store has no way to
 * change an entry's importance without embedding it again.
 */
const TOOL_LANE_IMPORTANCE = 1;

/**
 * What an item puts in the item lane. A tool is found by its sentence and
 * when to use it, under the tool label, unscaled; any other item by its
 * sentence, scaled by its importance.
 */
export function itemLaneEntry(item: {
	importance: number;
	text: string;
	tool?: MemoryItemTool;
	type: MemoryItemType;
}): { importance: number; label?: string; text: string } {
	if (item.type !== "tool") {
		return { importance: item.importance, text: item.text };
	}
	return {
		importance: TOOL_LANE_IMPORTANCE,
		label: TOOL_LABEL,
		text: item.tool ? `${item.text} ${item.tool.whenToUse}` : item.text,
	};
}

/**
 * Credit a follow-up answer to a tool: an outcome event linking the two, and
 * the tool's new weight. A follow-up anchored on a tool (#1104) credits
 * exactly that tool, as its anchor's answer says (`answerCredit`); one with
 * a What helped? pick (#1109) the tool picked; any other the tool used last
 * before the answer. Scheduled by every answer that credits one
 * (followUps/resolve.ts), in its own transaction so it can never fail one.
 * Once per card.
 */
export const creditAnswer = internalMutation({
	args: { cardId: v.id("follow_up_cards") },
	handler: async (ctx, { cardId }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		if (card) {
			await creditCard(ctx, card);
		}
		return null;
	},
	returns: v.null(),
});

/** A credit's tool and the I'll do it it spent: a guess a pick replaced. */
type Guess = NonNullable<Doc<"memory_outcome_events">["replaced"]>;

/**
 * The one credit a follow-up's answer gives, unless it has given it. A pick
 * keeps the guess it `replaced`; its Undo gives that guess back (`restore`).
 */
async function creditCard(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">,
	guess: { replaced?: Guess; restore?: Guess } = {}
): Promise<void> {
	const credit = card.status === "resolved" ? answerCredit(card) : null;
	if (!credit) {
		return;
	}
	const alreadyCredited =
		(await ctx.db
			.query("memory_outcome_events")
			.withIndex("by_cardId", (q) => q.eq("cardId", card._id))
			.first()) !== null;
	const session = await ctx.db.get("sessions", card.sessionId);
	// A crisis follow-up or session is never a verdict on a tool.
	const aboutCrisis =
		card.tier === "acute" || session?.safeguardLevel === "crisis";
	if (alreadyCredited || !session || aboutCrisis) {
		return;
	}
	const access = await memoryAccess(ctx, card.emotionalProfileId, "followUp");
	if (!access.personalMemory) {
		return;
	}
	const now = Date.now();
	const answeredAt = card.resolvedAt ?? now;
	let tool: Doc<"memory_items"> | null = null;
	let started: Doc<"follow_up_cards"> | null = null;
	if (creditsAnchoredTool(card.anchorKind)) {
		tool = card.anchorItemId
			? await anchoredTool(ctx, access, card.anchorItemId, now)
			: null;
	} else if (card.helpedPick) {
		// What they said helped (#1109), never a guess: a told tool only.
		const picked = await anchoredTool(ctx, access, card.helpedPick.itemId, now);
		tool = picked && isTold(picked) ? picked : null;
	} else if (guess.restore) {
		// The guess a pick replaced, while a reader may still hold it, and
		// the I'll do it it spent, unless another answer has spent it since.
		tool = await anchoredTool(ctx, access, guess.restore.itemId, now);
		const start = guess.restore.startedCardId
			? await ctx.db.get("follow_up_cards", guess.restore.startedCardId)
			: null;
		started =
			start?.toolStarted && start.toolStarted.creditedAt === undefined
				? start
				: null;
	} else {
		// A tool they said they'd do from an earlier check-in (#1108) was
		// used then: the window reaches back to it.
		started = await startedBefore(ctx, card, answeredAt);
		const from = Math.min(
			session.createdAt,
			started?.toolStarted?.at ?? session.createdAt
		);
		tool = await toolUsedBetween(ctx, access, from, answeredAt);
	}
	if (!tool) {
		return;
	}
	// The start is spent only on the tool it named: another tool used since
	// is the one this answer credits, and leaves the start as it was.
	const spends =
		started?.toolStarted &&
		(await anchoredTool(ctx, access, started.toolStarted.itemId, now))?._id ===
			tool._id
			? started
			: null;
	if (spends?.toolStarted) {
		await ctx.db.patch("follow_up_cards", spends._id, {
			toolStarted: { ...spends.toolStarted, creditedAt: now },
		});
	}
	const importance = toolWeightAfter(tool.importance, credit);
	await ctx.db.patch("memory_items", tool._id, { importance });
	await ctx.db.insert("memory_outcome_events", {
		answer: credit.answer,
		cardId: card._id,
		createdAt: now,
		emotionalProfileId: card.emotionalProfileId,
		importance,
		itemId: tool._id,
		...(guess.replaced ? { replaced: guess.replaced } : {}),
		sessionId: card.sessionId,
		...(spends ? { startedCardId: spends._id } : {}),
		weightBefore: tool.importance,
	});
}

/**
 * Decide a follow-up's credit again, now that its What helped? pick
 * (#1109) was made or undone: the credit it gave is taken back (the tool's
 * weight as it moved it, and an earlier I'll do it it spent), then given
 * again, so a pick replaces a guess and keeps it, and its Undo gives that
 * guess back while a reader may still hold it (a pick that replaced none,
 * the usual rule's). Still one credit per card. A credit from before #1109,
 * with no weight to go back to, stands (`creditMayMove`).
 */
export async function creditAgain(
	ctx: MutationCtx,
	cardId: Id<"follow_up_cards">
): Promise<void> {
	const given = await creditGiven(ctx, cardId);
	if (given) {
		if (given.weightBefore === undefined) {
			return;
		}
		await takeBack(ctx, given, given.weightBefore);
	}
	const card = await ctx.db.get("follow_up_cards", cardId);
	if (!card) {
		return;
	}
	if (card.helpedPick) {
		const replaced = given
			? {
					itemId: given.itemId,
					...(given.startedCardId
						? { startedCardId: given.startedCardId }
						: {}),
				}
			: undefined;
		await creditCard(ctx, card, { replaced });
	} else {
		await creditCard(ctx, card, { restore: given?.replaced });
	}
}

/** The credit a follow-up's answer gave, or null. */
const creditGiven = (ctx: QueryCtx, cardId: Id<"follow_up_cards">) =>
	ctx.db
		.query("memory_outcome_events")
		.withIndex("by_cardId", (q) => q.eq("cardId", cardId))
		.first();

/**
 * Whether a What helped? pick (#1109) may move this follow-up's credit: it
 * has given none yet, or one with a weight to go back to. A credit from
 * before #1109 stands, so its check-in offers no pick.
 */
export async function creditMayMove(
	ctx: QueryCtx,
	cardId: Id<"follow_up_cards">
): Promise<boolean> {
	const given = await creditGiven(ctx, cardId);
	return given === null || given.weightBefore !== undefined;
}

/** Undo one outcome event: its move of the tool's weight, and its start. */
async function takeBack(
	ctx: MutationCtx,
	event: Doc<"memory_outcome_events">,
	weightBefore: number
): Promise<void> {
	const access = await memoryAccess(ctx, event.emotionalProfileId, "followUp");
	// The weight lives on the tool's newest version (a new one keeps it).
	const tool = await anchoredTool(ctx, access, event.itemId, Date.now());
	if (tool) {
		const moved = event.importance - weightBefore;
		await ctx.db.patch("memory_items", tool._id, {
			importance: toolWeightAfter(tool.importance, {
				answer: event.answer,
				step: -moved,
			}),
		});
	}
	const started = event.startedCardId
		? await ctx.db.get("follow_up_cards", event.startedCardId)
		: null;
	if (started?.toolStarted?.creditedAt !== undefined) {
		const { at, itemId } = started.toolStarted;
		await ctx.db.patch("follow_up_cards", started._id, {
			toolStarted: { at, itemId },
		});
	}
	await ctx.db.delete("memory_outcome_events", event._id);
}

/** Earlier check-ins looked through for a tool they said they'd do. */
const STARTED_CARDS = 10;
/** How long a tool they said they'd do waits for an answer to credit it. */
export const STARTED_TOOL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The newest earlier check-in whose next step they took a tool from (#1108)
 * no answer has credited yet, started within the week before this answer,
 * or null.
 */
async function startedBefore(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">,
	answeredAt: number
): Promise<Doc<"follow_up_cards"> | null> {
	const earlier = await ctx.db
		.query("follow_up_cards")
		.withIndex("by_profile_status", (q) =>
			q
				.eq("emotionalProfileId", card.emotionalProfileId)
				.eq("status", "resolved")
		)
		.order("desc")
		.take(STARTED_CARDS);
	return (
		earlier.find(
			(c) =>
				c._id !== card._id &&
				c.toolStarted !== undefined &&
				c.toolStarted.creditedAt === undefined &&
				c.toolStarted.at < answeredAt &&
				c.toolStarted.at >= answeredAt - STARTED_TOOL_WINDOW_MS
		) ?? null
	);
}

/**
 * Mark a tool as used now (#1108): they said they'd do it from a check-in's
 * next step, so a later follow-up's answer credits it by the usual rule
 * (`creditAnswer`). Its newest version a reader may hold, and only a told
 * one; null when there is none to mark (forgotten, declined, memory off).
 */
export async function markToolUsed(
	ctx: MutationCtx,
	access: MemoryAccess,
	toolId: Id<"memory_items">,
	now: number
): Promise<Id<"memory_items"> | null> {
	const tool = await anchoredTool(ctx, access, toolId, now);
	if (!(tool && isTold(tool))) {
		return null;
	}
	await ctx.db.patch("memory_items", tool._id, { usedAt: now });
	return tool._id;
}

/**
 * The outcome events resting on these sessions: those of a follow-up about
 * one of them, and those crediting a tool kept from one (each version).
 * Called by `purgeSessions` before the items go, in the transaction that
 * deletes the sessions. A tool from a kit or the user rests on no session,
 * so neither it nor what it earned goes with one.
 */
export async function purgeSessionOutcomes(
	ctx: MutationCtx,
	sessionIds: Id<"sessions">[]
): Promise<void> {
	for (const sessionId of sessionIds) {
		const asked = await ctx.db
			.query("memory_outcome_events")
			.withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
			.collect();
		const taught = await ctx.db
			.query("memory_items")
			.withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
			.collect();
		const credited: Doc<"memory_outcome_events">[] = [];
		for (const item of taught) {
			credited.push(
				...(await ctx.db
					.query("memory_outcome_events")
					.withIndex("by_itemId", (q) => q.eq("itemId", item._id))
					.collect())
			);
		}
		for (const id of new Set([...asked, ...credited].map((e) => e._id))) {
			await ctx.db.delete("memory_outcome_events", id);
		}
	}
}
