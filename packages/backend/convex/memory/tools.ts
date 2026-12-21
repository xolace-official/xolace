import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { creditsAnchoredTool } from "../followUps/anchors";
import { sessionOfCard } from "../followUps/cardSession";
import { TOOL_LABEL } from "../rag";
import { checkInDueAt } from "./eventPolicy";
import {
	anchoredTool,
	type MemoryAccess,
	memoryAccess,
	timezoneOf,
	toolUsedBetween,
} from "./gate";
import { isTold } from "./itemPolicy";
import type { MemoryItemTool, MemoryItemType } from "./itemValidators";
import { answerCredit, toolWeightAfter } from "./toolOutcomes";

const TOOL_LANE_IMPORTANCE = 1;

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

async function sessionlessSince(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">
): Promise<number> {
	if (card.checkInKind !== "day_after" || !card.anchorDate) {
		return card.createdAt;
	}
	const dayBegan = checkInDueAt(
		card.anchorDate,
		await timezoneOf(ctx, card.emotionalProfileId),
		0
	);
	return Math.min(dayBegan, card.createdAt);
}

type Guess = NonNullable<Doc<"memory_outcome_events">["replaced"]>;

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
	const session = await sessionOfCard(ctx, card);
	const aboutCrisis =
		card.tier === "acute" || session?.safeguardLevel === "crisis";
	if (alreadyCredited || session === null || aboutCrisis) {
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
		const picked = await anchoredTool(ctx, access, card.helpedPick.itemId, now);
		tool = picked && isTold(picked) ? picked : null;
	} else if (guess.restore) {
		tool = await anchoredTool(ctx, access, guess.restore.itemId, now);
		const start = guess.restore.startedCardId
			? await ctx.db.get("follow_up_cards", guess.restore.startedCardId)
			: null;
		started =
			start?.toolStarted && start.toolStarted.creditedAt === undefined
				? start
				: null;
	} else {
		started = await startedBefore(ctx, card, answeredAt);
		// The tool used before: since the session the card checks in on, or
		// since a card opened without one was made. The morning after's card
		// (#1249) is made the day after: its tool may be one used on the day.
		const since = session?.createdAt ?? (await sessionlessSince(ctx, card));
		const from = Math.min(since, started?.toolStarted?.at ?? since);
		tool = await toolUsedBetween(ctx, access, from, answeredAt);
	}
	if (!tool) {
		return;
	}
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
		...(session && { sessionId: session._id }),
		...(spends ? { startedCardId: spends._id } : {}),
		weightBefore: tool.importance,
	});
}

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

const creditGiven = (ctx: QueryCtx, cardId: Id<"follow_up_cards">) =>
	ctx.db
		.query("memory_outcome_events")
		.withIndex("by_cardId", (q) => q.eq("cardId", cardId))
		.first();

export async function creditMayMove(
	ctx: QueryCtx,
	cardId: Id<"follow_up_cards">
): Promise<boolean> {
	const given = await creditGiven(ctx, cardId);
	return given === null || given.weightBefore !== undefined;
}

async function takeBack(
	ctx: MutationCtx,
	event: Doc<"memory_outcome_events">,
	weightBefore: number
): Promise<void> {
	const access = await memoryAccess(ctx, event.emotionalProfileId, "followUp");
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

const STARTED_CARDS = 10;
export const STARTED_TOOL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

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

/** Deletes the credits given to items about to be erased. */
export async function purgeItemOutcomes(
	ctx: MutationCtx,
	itemIds: Id<"memory_items">[]
): Promise<void> {
	for (const itemId of itemIds) {
		const credited = await ctx.db
			.query("memory_outcome_events")
			.withIndex("by_itemId", (q) => q.eq("itemId", itemId))
			.collect();
		for (const event of credited) {
			await ctx.db.delete("memory_outcome_events", event._id);
		}
	}
}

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
