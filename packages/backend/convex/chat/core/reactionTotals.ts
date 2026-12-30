import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { currentOf } from "./announcements";
import type { Reading } from "./conversations";
import { moveOn } from "./departure";
import { putReaction, reactionBy } from "./reactions";
import { loadConversation } from "./timeline";

/**
 * How many reacted to an announcement, and with what. Thousands can within a minute, so a reaction
 * writes only rows of that person's: the reaction, and a change that waits to be counted. A rollup
 * counts many changes in one go. Each says what the totals have its person as (`was`), so the
 * totals and the changes that wait are never out of step: a rollup that fails has counted nothing,
 * and whoever runs next counts it all.
 */

type Item = Doc<"chat_items">;
type ItemId = Id<"chat_items">;
type ProfileId = Id<"emotional_profiles">;
type Counts = Doc<"chat_reaction_totals">["counts"];

/** The most changes one rollup counts: two reads and a write each, well inside Convex's limits. */
const BATCH = 1000;
/**
 * A change this new waits for the next rollup. Reading up to the newest would have each reaction
 * that comes meanwhile start the rollup over.
 */
const SETTLED_MS = 1000;
/** Far longer than a change waits when all is well. */
const STUCK_MS = 60_000;
const ERASE_BATCH = 100;

const changeBy = (ctx: QueryCtx, itemId: ItemId, profileId: ProfileId) =>
	ctx.db
		.query("chat_reaction_changes")
		.withIndex("by_item_and_profile", (q) =>
			q.eq("itemId", itemId).eq("profileId", profileId)
		)
		.unique();

const totalsOf = (ctx: QueryCtx, itemId: ItemId) =>
	ctx.db
		.query("chat_reaction_totals")
		.withIndex("by_item", (q) => q.eq("itemId", itemId))
		.unique();

const firstWaiting = (ctx: QueryCtx) =>
	ctx.db.query("chat_reaction_changes").first();

/** These with one more or fewer of an emoji. One that nobody has left goes. */
function moved(counts: Counts, emoji: string | undefined, by: number): Counts {
	if (emoji === undefined || by === 0) {
		return counts;
	}
	const known = counts.some((one) => one.emoji === emoji);
	return (known ? counts : [...counts, { count: 0, emoji }])
		.map((one) =>
			one.emoji === emoji ? { count: one.count + by, emoji } : one
		)
		.filter(({ count }) => count > 0);
}

/**
 * Puts this person's one reaction on an announcement, in place of the last, or takes it off with
 * null. True when nobody has asked for a rollup yet, which the caller then must: while any change
 * waits, one is on its way.
 */
export async function reactToAnnouncement(
	ctx: MutationCtx,
	{ member: { profileId } }: Reading,
	item: Item,
	said: { emoji: string | null; now: number }
): Promise<boolean> {
	const last = await reactionBy(ctx, item._id, profileId);
	if (!(await putReaction(ctx, { item, last, profileId }, said))) {
		return false;
	}
	if (await changeBy(ctx, item._id, profileId)) {
		return false;
	}
	return await leaveChange(ctx, {
		itemId: item._id,
		profileId,
		was: last?.emoji,
	});
}

/** True when it is the first to wait. */
async function leaveChange(
	ctx: MutationCtx,
	change: Omit<Doc<"chat_reaction_changes">, "_creationTime" | "_id">
): Promise<boolean> {
	// Stops at the oldest, so it isn't in the way of the others who react now.
	const waiting = await firstWaiting(ctx);
	await ctx.db.insert("chat_reaction_changes", change);
	return !waiting;
}

/**
 * How many reacted with each emoji, the most used first, as this person sees it: with their own as
 * it is now, whether or not the totals have it yet.
 */
export async function countsFor(
	ctx: QueryCtx,
	itemId: ItemId,
	profileId: ProfileId
): Promise<{ count: number; emoji: string; mine: boolean }[]> {
	const counts = (await totalsOf(ctx, itemId))?.counts ?? [];
	const own = (await reactionBy(ctx, itemId, profileId))?.emoji;
	const change = await changeBy(ctx, itemId, profileId);
	return byMost(
		change ? moved(moved(counts, own, 1), change.was, -1) : counts
	).map((one) => ({ ...one, mine: one.emoji === own }));
}

const byMost = (counts: Counts) =>
	[...counts].sort((a, b) => b.count - a.count);

/** How many reacted with each emoji, the most used first, for staff. */
export const countsOf = async (
	ctx: QueryCtx,
	itemId: ItemId
): Promise<Counts> => byMost((await totalsOf(ctx, itemId))?.counts ?? []);

/** Whether a change has waited so long that the rollup it waits for can't be coming. */
export async function isRollupLost(
	ctx: QueryCtx,
	now: number
): Promise<boolean> {
	const oldest = await firstWaiting(ctx);
	return oldest !== null && oldest._creationTime < now - STUCK_MS;
}

/**
 * Counts the changes that wait, the oldest first, all at once with taking them off the list. The
 * conversation's `revision` moves once, however many were counted, but not the one phones keep
 * their copies by (`chat_announcements`): each would then fetch them all again every time. Says
 * what is left: `full`, more than one rollup counts, or `some` that were too new.
 */
export async function rollUp(
	ctx: MutationCtx,
	now: number
): Promise<"full" | "none" | "some"> {
	const changes = await ctx.db
		.query("chat_reaction_changes")
		.withIndex("by_creation_time", (q) =>
			q.lt("_creationTime", now - SETTLED_MS)
		)
		.take(BATCH);
	const moves = new Map<ItemId, Map<string, number>>();
	for (const { _id, itemId, profileId, was } of changes) {
		const is = profileId && (await reactionBy(ctx, itemId, profileId))?.emoji;
		const byEmoji = moves.get(itemId) ?? new Map<string, number>();
		moves.set(itemId, byEmoji);
		for (const [emoji, by] of [
			[was, -1],
			[is, 1],
		] as const) {
			if (emoji !== undefined) {
				byEmoji.set(emoji, (byEmoji.get(emoji) ?? 0) + by);
			}
		}
		await ctx.db.delete("chat_reaction_changes", _id);
	}
	let conversationId: Id<"chat_conversations"> | undefined;
	for (const [itemId, byEmoji] of moves) {
		conversationId =
			(await moveTotals(ctx, { byEmoji, itemId, now })) ?? conversationId;
	}
	if (conversationId) {
		const { revision } = await loadConversation(ctx, conversationId);
		await ctx.db.patch("chat_conversations", conversationId, {
			revision: revision + 1,
		});
	}
	if (changes.length === BATCH) {
		return "full";
	}
	return (await firstWaiting(ctx)) ? "some" : "none";
}

/** Moves one announcement's totals. Returns its conversation when they changed. */
async function moveTotals(
	ctx: MutationCtx,
	{
		byEmoji,
		itemId,
		now,
	}: { byEmoji: Map<string, number>; itemId: ItemId; now: number }
): Promise<Id<"chat_conversations"> | undefined> {
	const item = await ctx.db.get("chat_items", itemId);
	const changed = [...byEmoji].filter(([, by]) => by !== 0);
	if (!item || item.deletedAt !== undefined || changed.length === 0) {
		return;
	}
	const totals = await totalsOf(ctx, itemId);
	const counts = changed.reduce(
		(all, [emoji, by]) => moved(all, emoji, by),
		totals?.counts ?? []
	);
	if (totals) {
		await ctx.db.patch("chat_reaction_totals", totals._id, {
			counts,
			updatedAt: now,
		});
	} else {
		await ctx.db.insert("chat_reaction_totals", {
			counts,
			itemId,
			updatedAt: now,
		});
	}
	return item.conversationId;
}

/** For an announcement that is deleted. What waits to be counted on it, the next rollup drops. */
export async function dropTotals(
	ctx: MutationCtx,
	itemId: ItemId
): Promise<void> {
	const totals = await totalsOf(ctx, itemId);
	if (totals) {
		await ctx.db.delete("chat_reaction_totals", totals._id);
	}
}

/**
 * Account deletion: this person's reactions. The totals under announcements follow, by changes that
 * no longer say whose they were. Chats have no totals, but the other's saved copy is behind.
 * `first`: as `reactToAnnouncement` returns.
 */
export async function forgetReactionsBy(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<{ first: boolean; more: boolean }> {
	const reactions = await ctx.db
		.query("chat_reactions")
		.withIndex("by_profile", (q) => q.eq("profileId", profileId))
		.take(ERASE_BATCH);
	const announced = (await currentOf(ctx))?.conversationId;
	const chats = new Set<Id<"chat_conversations">>();
	let first = false;
	for (const { _id, conversationId, emoji, itemId } of reactions) {
		await ctx.db.delete("chat_reactions", _id);
		const isCounted = conversationId === announced;
		if (!isCounted) {
			chats.add(conversationId);
		}
		if (isCounted && !(await changeBy(ctx, itemId, profileId))) {
			first = (await leaveChange(ctx, { itemId, was: emoji })) || first;
		}
	}
	for (const conversationId of chats) {
		await moveOn(ctx, conversationId);
	}
	if (reactions.length === ERASE_BATCH) {
		// A change must still say whose it is when their reaction goes, or that is counted twice.
		return { first, more: true };
	}
	const changes = await ctx.db
		.query("chat_reaction_changes")
		.withIndex("by_profile", (q) => q.eq("profileId", profileId))
		.take(ERASE_BATCH);
	for (const { _id } of changes) {
		await ctx.db.patch("chat_reaction_changes", _id, { profileId: undefined });
	}
	return { first, more: changes.length === ERASE_BATCH };
}
