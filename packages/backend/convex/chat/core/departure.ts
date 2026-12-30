import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { DELETED_NAME } from "../../lib/camperTag";
import { dropEditOf } from "./edits";
import { clearReactions } from "./reactions";
import { holdText } from "./removedText";
import { loadConversation } from "./timeline";
import { clearEndMarks, forgetReceipt, stateFor } from "./unread";

/**
 * What is left of someone in a conversation that the other person keeps, once their account is
 * deleted (ADR 0016): that they were there, and a tombstone for each message of theirs the other
 * had. Their words are held for staff, as those of any deleted message are. When it is done, and
 * whether there is anyone to keep it for, is the kind's to say (`xolacers/accountDeletion.ts`).
 */

type Item = Doc<"chat_items">;
interface Whose {
	conversationId: Id<"chat_conversations">;
	profileId: Id<"emotional_profiles">;
}

/** Tells the other's phone that its saved copy is behind. */
export async function moveOn(
	ctx: MutationCtx,
	conversationId: Whose["conversationId"]
): Promise<void> {
	const { _id, revision } = await loadConversation(ctx, conversationId);
	await ctx.db.patch("chat_conversations", _id, { revision: revision + 1 });
}

/**
 * Takes them out of the conversation, and what it knows of them with their name. Nothing of theirs
 * is left to read, so whatever the other hadn't read is no longer marked. Call it once the
 * conversation has ended. Done again, it changes nothing.
 */
export async function removeMember(
	ctx: MutationCtx,
	{ conversationId, profileId }: Whose
): Promise<void> {
	const member = await ctx.db
		.query("chat_members")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId).eq("profileId", profileId)
		)
		.unique();
	if (member && member.state !== "account_deleted") {
		await ctx.db.patch("chat_members", member._id, {
			access: "none",
			nameShown: DELETED_NAME,
			state: "account_deleted",
		});
		await moveOn(ctx, conversationId);
	}
	const state = await stateFor(ctx, conversationId, profileId);
	if (state) {
		await ctx.db.delete("chat_states", state._id);
	}
	await forgetReceipt(ctx, { conversationId, profileId });
	const typing = await ctx.db
		.query("chat_typing")
		.withIndex("by_conversation_and_profile", (q) =>
			q.eq("conversationId", conversationId).eq("profileId", profileId)
		)
		.unique();
	if (typing) {
		await ctx.db.delete("chat_typing", typing._id);
	}
	await clearEndMarks(ctx, conversationId);
}

/** Messages one call empties. Each, its edit and its copy can be 100,000 bytes. */
const MESSAGES = 25;
const ROWS = 100;

/**
 * How far the erasing has come: through their messages by `seq`, then the reactions by when they
 * were made. A message still being checked comes first, before it could be let through.
 */
export const erasePlaceValidator = v.object({
	after: v.number(),
	stage: v.union(
		v.literal("pending"),
		v.literal("blocked"),
		v.literal("released"),
		v.literal("reactions"),
		v.literal("cards")
	),
});
type ErasePlace = Infer<typeof erasePlaceValidator>;
export const ERASE_FROM: ErasePlace = { after: 0, stage: "pending" };

/** The stage after each of the messages'. */
const AFTER = {
	blocked: "released",
	pending: "blocked",
	released: "reactions",
} as const;

const start = (stage: ErasePlace["stage"]): ErasePlace => ({ after: 0, stage });

/** Whether it still said something. One only its author had goes without a trace for the other. */
async function eraseMessage(
	ctx: MutationCtx,
	item: Item,
	now: number
): Promise<boolean> {
	if (item.deletedAt !== undefined || item.hidden) {
		return false;
	}
	await holdText(ctx, item, { now, reason: "account_deleted" });
	await dropEditOf(ctx, item._id);
	await ctx.db.patch("chat_items", item._id, {
		deletedAt: now,
		fallbackText: undefined,
		parts: [],
		// Or the check would still let it out.
		...(item.state === "pending" && { state: "blocked" }),
	});
	await clearReactions(ctx, item._id);
	return true;
}

async function eraseMessages(
	ctx: MutationCtx,
	{ conversationId, profileId }: Whose,
	{ after, stage }: ErasePlace & { stage: Item["state"] },
	now: number
): Promise<{ changed: boolean; next: ErasePlace }> {
	const items = await ctx.db
		.query("chat_items")
		.withIndex("by_conversation_author_state_and_seq", (q) =>
			q
				.eq("conversationId", conversationId)
				.eq("authorProfileId", profileId)
				.eq("state", stage)
				.gt("seq", after)
		)
		.take(MESSAGES);
	let changed = false;
	for (const item of items) {
		changed = (await eraseMessage(ctx, item, now)) || changed;
	}
	const last = items.length === MESSAGES ? items.at(-1) : undefined;
	return {
		changed: changed && stage === "released",
		next: last ? { after: last.seq, stage } : start(AFTER[stage]),
	};
}

/** Theirs, on what the other wrote. */
async function eraseReactions(
	ctx: MutationCtx,
	{ conversationId, profileId }: Whose,
	after: number
): Promise<{ changed: boolean; next: ErasePlace }> {
	const reactions = await ctx.db
		.query("chat_reactions")
		.withIndex("by_conversation", (q) =>
			q.eq("conversationId", conversationId).gt("_creationTime", after)
		)
		.take(ROWS);
	const theirs = reactions.filter((row) => row.profileId === profileId);
	for (const { _id } of theirs) {
		await ctx.db.delete("chat_reactions", _id);
	}
	const last = reactions.length === ROWS ? reactions.at(-1) : undefined;
	return {
		changed: theirs.length > 0,
		next: last
			? { after: last._creationTime, stage: "reactions" }
			: start("cards"),
	};
}

/** The cards for their eyes only. False: call again for the rest. */
async function eraseCards(
	ctx: MutationCtx,
	{ conversationId, profileId }: Whose
): Promise<boolean> {
	const cards = await ctx.db
		.query("chat_items")
		.withIndex("by_conversation_audience_and_seq", (q) =>
			q.eq("conversationId", conversationId).eq("audience", profileId)
		)
		.take(ROWS);
	for (const { _id } of cards) {
		await ctx.db.delete("chat_items", _id);
	}
	return cards.length < ROWS;
}

/**
 * Empties some of what they wrote there, from this place on, and says where to go on. Null once
 * nothing is left. Done again from the start, it finds only what it hadn't come to.
 */
export async function eraseSome(
	ctx: MutationCtx,
	whose: Whose,
	{ now, place }: { now: number; place: ErasePlace }
): Promise<ErasePlace | null> {
	const { after, stage } = place;
	if (stage === "cards") {
		return (await eraseCards(ctx, whose)) ? null : place;
	}
	const { changed, next } =
		stage === "reactions"
			? await eraseReactions(ctx, whose, after)
			: await eraseMessages(ctx, whose, { after, stage }, now);
	if (changed) {
		await moveOn(ctx, whose.conversationId);
	}
	return next;
}
