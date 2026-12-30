import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
	cardValidator,
	conversationKindValidator,
	conversationStatusValidator,
	editStateValidator,
	itemAuthorValidator,
	itemPartValidator,
	itemStateValidator,
	itemTypeValidator,
	memberRoleValidator,
	notSentReasonValidator,
	removedReasonValidator,
	timelineEventValidator,
} from "./validators";

/**
 * The conversation core's tables (`docs/plan/chat-v1.md` §1.1). Only `chat/core/`
 * reads or writes them (ADR 0018, `boundary.test.ts`). The plan's other `chat_*`
 * tables arrive with the tickets that first write them.
 */

export const chatTables = {
	/**
	 * One row, from the first announcement on: which conversation is theirs, and what the badge and
	 * Connect go by (`core/announcements.ts`). Those run for everyone, so they read this and never
	 * the conversation, whose `revision` moves for things that are no news. Only news moves this.
	 */
	chat_announcements: defineTable({
		conversationId: v.id("chat_conversations"),
		/** The ordinals of those deleted: nobody has them left to read. */
		deleted: v.optional(v.array(v.number())),
		/** The newest there is. Absent while every one is deleted. */
		lastItemId: v.optional(v.id("chat_items")),
		/** The last one's, so how many there were to have read. 0 while there is none. */
		lastOrdinal: v.number(),
		/** What the conversation's was as this last moved. */
		revision: v.number(),
	}),

	chat_blocks: defineTable({
		blockedProfileId: v.id("emotional_profiles"),
		/**
		 * Every row has it. A block from before Chat v1, which nobody recorded who made, has no row:
		 * the chat's own `closedReason` says it (`docs/plan/chat-v1.md` §5.1).
		 */
		blockerProfileId: v.optional(v.id("emotional_profiles")),
		createdAt: v.number(),
	})
		.index("by_blocked_and_blocker", ["blockedProfileId", "blockerProfileId"])
		.index("by_blocker_and_blocked", ["blockerProfileId", "blockedProfileId"]),

	chat_conversations: defineTable({
		closedAt: v.optional(v.number()),
		closesAt: v.optional(v.number()),
		createdAt: v.number(),
		edgeJobId: v.optional(v.id("_scheduled_functions")),
		/** Only widens: an old build shows a kind it doesn't know as "Update Xolace". */
		kind: conversationKindValidator,
		/** Time of the last released item: inbox order and the quiet-rest sweep. */
		lastItemAt: v.number(),
		/** Messages released so far, in the order they were released. */
		lastOrdinal: v.number(),
		/** The highest `seq` of what was released. A message held or blocked past it moves nothing. */
		lastSeq: v.number(),
		/** The moderation lock, beside `status` so a takedown never overwrites it. */
		lock: v.optional(
			v.object({
				at: v.number(),
				reportId: v.optional(v.id("moderation_reports")),
			})
		),
		openedAt: v.optional(v.number()),
		opensAt: v.optional(v.number()),
		postingPolicy: v.union(
			v.literal("members"),
			v.literal("staff_only"),
			v.literal("facilitator_only")
		),
		retainUntil: v.optional(v.number()),
		/** Bumped by any change a cached window must see: the offline catch-up key. */
		revision: v.number(),
		/** The gate. Why it rested or closed is in the kind's own row (ADR 0015). */
		status: conversationStatusValidator,
	})
		.index("by_kind_status_and_lastItemAt", ["kind", "status", "lastItemAt"])
		.index("by_status_and_closesAt", ["status", "closesAt"])
		.index("by_status_and_opensAt", ["status", "opensAt"]),

	/** One row: when `CHAT_V1_LIVE` was first found on. It never moves (`core/cutover.ts`). */
	chat_cutover: defineTable({ flippedAt: v.number() }),

	/**
	 * Edits of messages others have, one row each (`core/edits.ts`). Never read for anyone but
	 * their author.
	 */
	chat_edits: defineTable({
		/** Why the check blocked it. */
		blockReason: v.optional(notSentReasonValidator),
		conversationId: v.id("chat_conversations"),
		createdAt: v.number(),
		itemId: v.id("chat_items"),
		/** Held or blocked, and still its author's to see: one a message at most. */
		open: v.boolean(),
		/** None once it was released, when the message has them, or given up. */
		parts: v.array(itemPartValidator),
		profileId: v.id("emotional_profiles"),
		state: editStateValidator,
	})
		.index("by_conversation_profile_and_open", [
			"conversationId",
			"profileId",
			"open",
		])
		.index("by_item_and_open", ["itemId", "open"])
		.index("by_state_and_createdAt", ["state", "createdAt"]),

	chat_items: defineTable({
		/** Absent: everyone. Set: this member only (`core/privateCards.ts`). */
		audience: v.optional(v.id("emotional_profiles")),
		author: itemAuthorValidator,
		/** Flat copy of a member author, for the indexes. */
		authorProfileId: v.optional(v.id("emotional_profiles")),
		/** On a private card: when the message it stands beside was written. */
		besideAt: v.optional(v.number()),
		/** Why the check before delivery blocked it. */
		blockReason: v.optional(notSentReasonValidator),
		card: v.optional(cardValidator),
		/** The device's idempotency key. */
		clientId: v.optional(v.string()),
		conversationId: v.id("chat_conversations"),
		createdAt: v.number(),
		/** Its author took it back: a tombstone, or just gone if nobody else ever had it. */
		deletedAt: v.optional(v.number()),
		editedAt: v.optional(v.number()),
		/** On an announcement: the Clerk id of who edited it last. Never returned to a camper. */
		editedBy: v.optional(v.string()),
		/** The edit that its words come from. Absent: they are as it was sent. */
		editId: v.optional(v.id("chat_edits")),
		event: v.optional(timelineEventValidator),
		/**
		 * What a build shows for an item or part it doesn't know. Absent on a message, whose `parts`
		 * say it (`itemView`): a page reads each message, and what it quotes, whole.
		 */
		fallbackText: v.optional(v.string()),
		/** Xolace's "removed by Xolace" tombstone. */
		hidden: v.optional(
			v.object({
				at: v.number(),
				reportId: v.optional(v.id("moderation_reports")),
			})
		),
		/** The conversation's `lastOrdinal` once this item released. None on a private card. */
		ordinal: v.optional(v.number()),
		parts: v.array(itemPartValidator),
		quoteOf: v.optional(v.id("chat_items")),
		releasedAt: v.optional(v.number()),
		schemaVersion: v.number(),
		/**
		 * Its own place in the timeline, but for a private card: the item's it stands beside, or one
		 * ahead of an event (`addEvent`).
		 * Never told to anyone: it skips where a message was held or blocked (`view.ts`).
		 */
		seq: v.number(),
		state: itemStateValidator,
		/** An announcement's, if it has one. */
		title: v.optional(v.string()),
		type: itemTypeValidator,
		viewOnce: v.optional(v.boolean()),
	})
		.index("by_author_and_createdAt", ["authorProfileId", "createdAt"])
		.index("by_conversation_and_ordinal", ["conversationId", "ordinal"])
		.index("by_conversation_and_seq", ["conversationId", "seq"])
		.index("by_conversation_audience_and_seq", [
			"conversationId",
			"audience",
			"seq",
		])
		.index("by_conversation_audience_state_and_seq", [
			"conversationId",
			"audience",
			"state",
			"seq",
		])
		.index("by_conversation_author_and_clientId", [
			"conversationId",
			"authorProfileId",
			"clientId",
		])
		.index("by_conversation_author_state_and_seq", [
			"conversationId",
			"authorProfileId",
			"state",
			"seq",
		])
		.index("by_conversation_state_and_seq", ["conversationId", "state", "seq"])
		.index("by_quote", ["quoteOf"])
		.index("by_state_and_createdAt", ["state", "createdAt"]),

	chat_members: defineTable({
		/** `none` reads as not a member: not found. */
		access: v.union(
			v.literal("read_write"),
			v.literal("read_only"),
			v.literal("none")
		),
		conversationId: v.id("chat_conversations"),
		/** The first `seq` this member sees. */
		joinedAtSeq: v.number(),
		/** What others see them as. The core never reads a real name. */
		nameShown: v.string(),
		profileId: v.id("emotional_profiles"),
		role: memberRoleValidator,
		state: v.union(
			v.literal("active"),
			v.literal("left"),
			v.literal("removed"),
			/** Only that they were here is left (`core/departure.ts`). */
			v.literal("account_deleted")
		),
	})
		.index("by_conversation_and_profile", ["conversationId", "profileId"])
		.index("by_profile_and_state", ["profileId", "state"]),

	/**
	 * Reactions to announcements that the totals don't have yet, one a person on each
	 * (`core/reactionTotals.ts`). The person's reaction says how it is now.
	 */
	chat_reaction_changes: defineTable({
		itemId: v.id("chat_items"),
		/** Absent once their account is deleted: only what they had has to come off. */
		profileId: v.optional(v.id("emotional_profiles")),
		/** What the totals have them as. Absent: nothing. */
		was: v.optional(v.string()),
	})
		.index("by_item_and_profile", ["itemId", "profileId"])
		.index("by_profile", ["profileId"]),

	/** How many reacted to an announcement, a few seconds behind (`core/reactionTotals.ts`). */
	chat_reaction_totals: defineTable({
		counts: v.array(v.object({ count: v.number(), emoji: v.string() })),
		itemId: v.id("chat_items"),
		updatedAt: v.number(),
	}).index("by_item", ["itemId"]),

	/** One a person on each message (`core/reactions.ts`). */
	chat_reactions: defineTable({
		at: v.number(),
		conversationId: v.id("chat_conversations"),
		/** Exactly one (`limits.ts`), whichever: the app's own grid isn't the limit. */
		emoji: v.string(),
		itemId: v.id("chat_items"),
		profileId: v.id("emotional_profiles"),
	})
		.index("by_conversation", ["conversationId"])
		.index("by_item_and_profile", ["itemId", "profileId"])
		.index("by_profile", ["profileId"]),

	/**
	 * How far each person has let the other know they read, once they have. Apart from
	 * `chat_states`: the other's thread and list read this row, and a query runs again for any
	 * change to a row it read, so on that one it would for every count, mute and push of theirs.
	 */
	chat_receipts: defineTable({
		conversationId: v.id("chat_conversations"),
		/** Only what was read while both people had read receipts on (`chat/receipts.ts`). */
		ordinal: v.number(),
		profileId: v.id("emotional_profiles"),
	}).index("by_conversation_and_profile", ["conversationId", "profileId"]),

	/** What messages said before they were deleted, edited or hidden (ADR 0016). No client reads it. */
	chat_removed_text: defineTable({
		/** Absent on an announcement, which has `staff`. */
		authorProfileId: v.optional(v.id("emotional_profiles")),
		conversationId: v.id("chat_conversations"),
		/** The edit that brought these words. Absent: they are as they were sent. */
		editId: v.optional(v.id("chat_edits")),
		itemId: v.id("chat_items"),
		parts: v.array(itemPartValidator),
		/** When the daily sweep may purge it (#1319), unless a report still needs it. */
		purgeAfter: v.number(),
		reason: removedReasonValidator,
		removedAt: v.number(),
		/** On an announcement: who wrote these words, by Clerk id, and when. */
		staff: v.optional(v.object({ at: v.number(), clerkUserId: v.string() })),
		/** On an announcement that had one. */
		title: v.optional(v.string()),
	})
		.index("by_author", ["authorProfileId"])
		.index("by_conversation", ["conversationId"])
		.index("by_item_and_edit", ["itemId", "editId"])
		.index("by_item_and_removedAt", ["itemId", "removedAt"])
		.index("by_purgeAfter", ["purgeAfter"]),

	/** Apart from `chat_members`, so marking read never re-runs a roster read. */
	chat_states: defineTable({
		/** When they archived it. Absent: it is in their list (`core/archive.ts`). */
		archivedAt: v.optional(v.number()),
		conversationId: v.id("chat_conversations"),
		/**
		 * The conversation's `lastItemAt`, while they can read it: their list reads in order off the
		 * index and never the chats beyond what it shows (`placeInLists`). Absent on what is in
		 * nobody's list: the announcements, and a chat taken from them.
		 */
		lastItemAt: v.optional(v.number()),
		/** When a push here last sounded. Absent: never, or they have read the chat since. */
		lastPushedAt: v.optional(v.number()),
		/** What it was about: a message, or the chat picked back up. */
		lastPushedItemId: v.optional(v.id("chat_items")),
		markedUnread: v.optional(v.boolean()),
		mute: v.optional(v.object({ until: v.optional(v.number()) })),
		profileId: v.id("emotional_profiles"),
		readOrdinal: v.number(),
		readSeq: v.number(),
		/** Others' messages released past `readOrdinal`, up to 100 (`core/unread.ts`). Absent: none. */
		unread: v.optional(v.number()),
		/**
		 * What `unread` was as the chat ended, when that alone put the mark on it. Absent beside a
		 * mark they made themselves, which only they take off.
		 */
		unreadAtEnd: v.optional(v.number()),
	})
		.index("by_conversation_and_profile", ["conversationId", "profileId"])
		.index("by_profile_and_archivedAt", ["profileId", "archivedAt"])
		.index("by_profile_archivedAt_and_lastItemAt", [
			"profileId",
			"archivedAt",
			"lastItemAt",
		])
		.index("by_profile_and_unread", ["profileId", "unread"]),

	/** Apart from every other table (`core/typing.ts`). A row outlives its `until`: read past it. */
	chat_typing: defineTable({
		conversationId: v.id("chat_conversations"),
		profileId: v.id("emotional_profiles"),
		until: v.number(),
	}).index("by_conversation_and_profile", ["conversationId", "profileId"]),
};
