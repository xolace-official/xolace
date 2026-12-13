import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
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
// answer within a week. An outcome event links the two, and
// the answer moves the tool's weight (memory/toolOutcomes.ts), which recall
// ranks tools by.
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
 * exactly that tool, as its anchor's answer says (`answerCredit`); any other
 * credits the tool used last before the answer. Scheduled by every answer
 * that credits one (followUps/resolve.ts), in its own transaction so it can
 * never fail one. Once per card.
 */
export const creditAnswer = internalMutation({
	args: { cardId: v.id("follow_up_cards") },
	handler: async (ctx, { cardId }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		const credit = card?.status === "resolved" ? answerCredit(card) : null;
		if (!(card && credit)) {
			return null;
		}
		const alreadyCredited =
			(await ctx.db
				.query("memory_outcome_events")
				.withIndex("by_cardId", (q) => q.eq("cardId", cardId))
				.first()) !== null;
		const session = await ctx.db.get("sessions", card.sessionId);
		// A crisis follow-up or session is never a verdict on a tool.
		const aboutCrisis =
			card.tier === "acute" || session?.safeguardLevel === "crisis";
		if (alreadyCredited || !session || aboutCrisis) {
			return null;
		}
		const access = await memoryAccess(ctx, card.emotionalProfileId, "followUp");
		if (!access.personalMemory) {
			return null;
		}
		const now = Date.now();
		const answeredAt = card.resolvedAt ?? now;
		let tool: Doc<"memory_items"> | null = null;
		let started: Doc<"follow_up_cards"> | null = null;
		if (creditsAnchoredTool(card.anchorKind)) {
			tool = card.anchorItemId
				? await anchoredTool(ctx, access, card.anchorItemId)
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
			return null;
		}
		// The start is spent only on the tool it named: another tool used since
		// is the one this answer credits, and leaves the start as it was.
		if (
			started?.toolStarted &&
			(await anchoredTool(ctx, access, started.toolStarted.itemId))?._id ===
				tool._id
		) {
			await ctx.db.patch("follow_up_cards", started._id, {
				toolStarted: { ...started.toolStarted, creditedAt: now },
			});
		}
		const importance = toolWeightAfter(tool.importance, credit);
		await ctx.db.patch("memory_items", tool._id, { importance });
		await ctx.db.insert("memory_outcome_events", {
			answer: credit.answer,
			cardId,
			createdAt: now,
			emotionalProfileId: card.emotionalProfileId,
			importance,
			itemId: tool._id,
			sessionId: card.sessionId,
		});
		return null;
	},
	returns: v.null(),
});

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
	const tool = await anchoredTool(ctx, access, toolId);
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
		const credited = [];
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
