import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { TOOL_LABEL } from "../rag";
import { itemInReach, type MemoryAccess, memoryAccess } from "./gate";
import type { MemoryItemTool, MemoryItemType } from "./itemValidators";
import { isCreditedAnswer, toolWeightAfter } from "./toolOutcomes";

// =============================================================
// TOOLS AND OUTCOMES (#1079, support kit hooks, ADR 0013).
//
// A tool item is something that helps a user: extraction keeps one when they
// say something helped (memory/items.ts), stamped `usedAt` with that session.
// When they answer a follow-up, the tool used last between the session it
// asks about and the answer is credited: an outcome event links the two, and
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

/** Tools looked through, newest use first, for the one a reader may see. */
const TOOL_SEARCH = 20;

/**
 * The tool a reader may see that was used last in [from, to], or null: the
 * one a follow-up answer in that time credits.
 */
async function toolUsedBetween(
	ctx: QueryCtx,
	access: MemoryAccess,
	from: number,
	to: number
): Promise<Doc<"memory_items"> | null> {
	const used = await ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_usedAt", (q) =>
			q
				.eq("emotionalProfileId", access.profileId)
				.gte("usedAt", from)
				.lte("usedAt", to)
		)
		.order("desc")
		.take(TOOL_SEARCH);
	const now = Date.now();
	for (const item of used) {
		if (item.type === "tool" && (await itemInReach(ctx, access, item, now))) {
			return item;
		}
	}
	return null;
}

/**
 * Credit a follow-up answer to the tool used before it: an outcome event
 * linking the two, and the tool's new weight. Scheduled by every answer
 * (followUps/resolve.ts), in its own transaction so it can never fail one.
 * Once per card.
 */
export const creditAnswer = internalMutation({
	args: { cardId: v.id("follow_up_cards") },
	handler: async (ctx, { cardId }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		const answer = card?.userResponse;
		if (
			!(card && card.status === "resolved" && isCreditedAnswer(answer)) ||
			card.tier === "acute"
		) {
			return null;
		}
		const credited = await ctx.db
			.query("memory_outcome_events")
			.withIndex("by_cardId", (q) => q.eq("cardId", cardId))
			.first();
		const session = await ctx.db.get("sessions", card.sessionId);
		if (credited || !session || session.safeguardLevel === "crisis") {
			return null;
		}
		const access = await memoryAccess(ctx, card.emotionalProfileId, "followUp");
		if (!access.personalMemory) {
			return null;
		}
		const now = Date.now();
		const tool = await toolUsedBetween(
			ctx,
			access,
			session.createdAt,
			card.resolvedAt ?? now
		);
		if (!tool) {
			return null;
		}
		const importance = toolWeightAfter(tool.importance, answer);
		await ctx.db.patch("memory_items", tool._id, { importance });
		await ctx.db.insert("memory_outcome_events", {
			answer,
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
