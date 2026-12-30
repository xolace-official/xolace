import type { PaginationOptions } from "convex/server";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { createConversation, type Reading } from "./conversations";
import { loadConversation, nextSeq, SCHEMA_VERSION } from "./timeline";
import { stateFor } from "./unread";

/**
 * The one conversation everyone reads and nobody is in. The first `addAnnouncement` makes it: two at
 * once both read that there is none, so Convex runs the second again, and it finds the first's.
 */

type Item = Doc<"chat_items">;
type ProfileId = Id<"emotional_profiles">;

/** Null until something was announced. */
export const currentOf = (ctx: QueryCtx) =>
	ctx.db.query("chat_announcements").first();

/** The one already announced under this key, if any. */
export async function announcementSentAs(
	ctx: QueryCtx,
	clientId: string
): Promise<Item | null> {
	const current = await currentOf(ctx);
	return (
		current &&
		(await ctx.db
			.query("chat_items")
			.withIndex("by_conversation_author_and_clientId", (q) =>
				q
					.eq("conversationId", current.conversationId)
					.eq("authorProfileId", undefined)
					.eq("clientId", clientId)
			)
			.first())
	);
}

/**
 * The announcements there are. Deleting one takes it out of what is released
 * (`announcementActs.ts`), so whatever everyone reads passes it by.
 */
const releasedIn = (ctx: QueryCtx, conversationId: Id<"chat_conversations">) =>
	ctx.db
		.query("chat_items")
		.withIndex("by_conversation_audience_state_and_seq", (q) =>
			q
				.eq("conversationId", conversationId)
				.eq("audience", undefined)
				.eq("state", "released")
		)
		.order("desc");

export const newestIn = (
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">
): Promise<Item | null> => releasedIn(ctx, conversationId).first();

/** The announcement by this id, one that is deleted too. Null for anything else. */
export async function announcementBy(
	ctx: QueryCtx,
	itemId: string
): Promise<Item | null> {
	const id = ctx.db.normalizeId("chat_items", itemId);
	const item = id && (await ctx.db.get("chat_items", id));
	const current = await currentOf(ctx);
	return item && item.conversationId === current?.conversationId ? item : null;
}

/** Every one, the newest first. For staff: it says who wrote each. */
export async function announcementsPage(
	ctx: QueryCtx,
	paginationOpts: PaginationOptions
) {
	const current = await currentOf(ctx);
	return current
		? await releasedIn(ctx, current.conversationId).paginate(paginationOpts)
		: { continueCursor: "", isDone: true, page: [] };
}

/** Announces it, to everyone at once: no check holds what staff write. */
export async function addAnnouncement(
	ctx: MutationCtx,
	{
		now,
		staffClerkUserId,
		...said
	}: Pick<Item, "clientId" | "parts" | "title"> & {
		now: number;
		staffClerkUserId: string;
	}
): Promise<Id<"chat_items">> {
	const current = await currentOf(ctx);
	const conversationId =
		current?.conversationId ??
		(await createConversation(ctx, {
			kind: "announcements",
			members: [],
			now,
			postingPolicy: "staff_only",
		}));
	const conversation = await loadConversation(ctx, conversationId);
	const seq = await nextSeq(ctx, conversation);
	const lastOrdinal = conversation.lastOrdinal + 1;
	const revision = conversation.revision + 1;
	const lastItemId = await ctx.db.insert("chat_items", {
		...said,
		author: { kind: "xolace", staffClerkUserId },
		conversationId,
		createdAt: now,
		ordinal: lastOrdinal,
		releasedAt: now,
		schemaVersion: SCHEMA_VERSION,
		seq,
		state: "released",
		type: "message",
	});
	await ctx.db.patch("chat_conversations", conversationId, {
		lastItemAt: now,
		lastOrdinal,
		lastSeq: seq,
		revision,
	});
	const moved = { conversationId, lastItemId, lastOrdinal, revision };
	if (current) {
		await ctx.db.patch("chat_announcements", current._id, moved);
	} else {
		await ctx.db.insert("chat_announcements", moved);
	}
	return lastItemId;
}

/** The announcements as this person reads them, or null when this isn't their conversation. */
export async function announcementsReadBy(
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">,
	profileId: ProfileId
): Promise<Reading | null> {
	const conversation = await ctx.db.get("chat_conversations", conversationId);
	return conversation?.kind === "announcements"
		? { conversation, member: { joinedAtSeq: 1, profileId } }
		: null;
}

/**
 * How many this person hasn't read: the whole history for someone who never opened them, also when
 * they joined after. Nobody reading them writes one, so it needn't be stored for each person. Who
 * read one that was the last until it was deleted has read past the end.
 */
function unreadOf(
	{ deleted = [], lastOrdinal }: Doc<"chat_announcements">,
	state: Doc<"chat_states"> | null
): number {
	const read = state?.readOrdinal ?? 0;
	const gone = deleted.filter((one) => one > read && one < lastOrdinal);
	return Math.max(0, lastOrdinal - read) - gone.length;
}

/** For the badge. `except`: the conversation they are reading. */
export async function unreadAnnouncements(
	ctx: QueryCtx,
	profileId: ProfileId,
	except?: Id<"chat_conversations">
): Promise<number> {
	const current = await currentOf(ctx);
	return current && current.conversationId !== except
		? unreadOf(current, await stateFor(ctx, current.conversationId, profileId))
		: 0;
}

/** For Connect: the last one, and how many this person hasn't read. Null while there is none. */
export async function latestAnnouncement(
	ctx: QueryCtx,
	profileId: ProfileId
): Promise<{
	conversationId: Id<"chat_conversations">;
	item: Item;
	revision: number;
	unread: number;
} | null> {
	const current = await currentOf(ctx);
	const item =
		current?.lastItemId && (await ctx.db.get("chat_items", current.lastItemId));
	if (!item) {
		return null;
	}
	const { conversationId, revision } = current;
	return {
		conversationId,
		item,
		revision,
		unread: unreadOf(current, await stateFor(ctx, conversationId, profileId)),
	};
}

/**
 * This person has seen the announcements up to this one. Their state row is made the first time,
 * and only here: none of the others need one. The position never moves back, and an item from
 * another conversation changes nothing. True when it moved.
 */
export async function markAnnouncementsRead(
	ctx: MutationCtx,
	{ conversation, member: { profileId } }: Reading,
	throughItemId: Id<"chat_items">
): Promise<boolean> {
	const conversationId = conversation._id;
	const item = await ctx.db.get("chat_items", throughItemId);
	if (item?.conversationId !== conversationId || item.ordinal === undefined) {
		return false;
	}
	const read = { readOrdinal: item.ordinal, readSeq: item.seq };
	const state = await stateFor(ctx, conversationId, profileId);
	if (!state) {
		await ctx.db.insert("chat_states", { conversationId, profileId, ...read });
		return true;
	}
	if (item.ordinal <= state.readOrdinal) {
		return false;
	}
	await ctx.db.patch("chat_states", state._id, read);
	return true;
}

/** Account deletion: how far this person had read. True while more remains, which is never. */
export async function forgetAnnouncementsRead(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	const current = await currentOf(ctx);
	const state =
		current && (await stateFor(ctx, current.conversationId, profileId));
	if (state) {
		await ctx.db.delete("chat_states", state._id);
	}
	return false;
}
