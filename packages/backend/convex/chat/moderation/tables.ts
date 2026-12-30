import { defineTable } from "convex/server";
import { v } from "convex/values";
import { specialtyValidator } from "../../lib/specialties";
import { memberRoleValidator, removedReasonValidator } from "../validators";
import {
	findingsFields,
	reportActionValidator,
	reportReasonValidator,
	restrictionLengthValidator,
	verdictSourceValidator,
} from "./validators";

/**
 * Chat's moderation tables (`docs/plan/chat-v1.md` §1.2). Named `moderation_*`, not
 * `chat_*`, so they stay outside the core's wall.
 */

export const chatModerationTables = {
	/**
	 * How the ban on a deleted account knows its owner again: a row for each way they signed in, as a
	 * code that only we can make (`signIns.ts`). Never sent to anyone, nor logged.
	 */
	moderation_ban_codes: defineTable({
		banId: v.id("moderation_restrictions"),
		code: v.string(),
		/** A year from the ban. */
		endsAt: v.number(),
	})
		.index("by_ban", ["banId"])
		.index("by_code_and_ban", ["code", "banId"])
		.index("by_endsAt", ["endsAt"]),
	/**
	 * What staff write on a report for each other. Never changed, and nobody else is shown it. Kept
	 * for a year after its report was closed (`retention.ts`).
	 */
	moderation_notes: defineTable({
		at: v.number(),
		reportId: v.id("moderation_reports"),
		staffClerkUserId: v.string(),
		text: v.string(),
	}).index("by_report_and_at", ["reportId", "at"]),

	/** One a report by a person, or by the check of a message already let through. */
	moderation_reports: defineTable({
		/** Set with `resolvedAt` and `resolvedByClerkUserId`, once it is closed. */
		action: v.optional(reportActionValidator),
		/** When staff were sent an email about it. None when the hour had no room for one (`alert.ts`). */
		alertedAt: v.optional(v.number()),
		/** Closing it took its message down too, with a warning, a restriction or a ban. */
		alsoHid: v.optional(v.boolean()),
		/** The reporter's own key for sending it again. */
		clientId: v.optional(v.string()),
		/** Absent on one made before there was a chat: from a request, or a Xolacer's page. */
		conversationId: v.optional(v.id("chat_conversations")),
		/** The seeker who made it, where it counts towards a pause (`xolacers/pause.ts`). */
		countedFrom: v.optional(v.id("emotional_profiles")),
		createdAt: v.number(),
		/**
		 * On the check's, once its evidence is deleted: which words that showed, by the edit that brought
		 * them, or null as they were sent. Heard again, they open no other report (`late.ts`).
		 */
		heardIn: v.optional(v.array(v.union(v.null(), v.id("chat_edits")))),
		/**
		 * On one with nothing in the chat to go by: the same on all this reporter made of this person, so
		 * that they still count as one once `reporterProfileId` is gone (`sanctions.ts`).
		 */
		incident: v.optional(v.string()),
		/** The message reported. Absent on a report of a person. */
		itemId: v.optional(v.id("chat_items")),
		/** On a report of a person: the latest message there was, if any. */
		latestItemId: v.optional(v.id("chat_items")),
		/** Of the restriction it was closed with. That one may end sooner, for another. */
		length: v.optional(restrictionLengthValidator),
		/** What they wrote under `something_else`. It goes with the evidence. */
		otherText: v.optional(v.string()),
		/** The order of the queue: a `severe` result of the check, a report of a Xolacer, the rest. */
		priority: v.union(
			v.literal("severe"),
			v.literal("xolacer"),
			v.literal("normal")
		),
		/**
		 * On a closed one: when the next of what it keeps goes (`retention.ts`), the evidence and
		 * `otherText` first, then the notes. None once nothing is left.
		 */
		purgeAfter: v.optional(v.number()),
		/** When it last told staff that someone may not be safe. */
		raisedAt: v.optional(v.number()),
		reason: reportReasonValidator,
		/** Absent on the check's, and once their account is deleted. */
		reporterProfileId: v.optional(v.id("emotional_profiles")),
		/** When a card in the chat told them that it was closed (`outcome.ts`). */
		reporterToldAt: v.optional(v.number()),
		resolvedAt: v.optional(v.number()),
		/** The Clerk id of the staff member who closed it. */
		resolvedByClerkUserId: v.optional(v.string()),
		source: v.union(v.literal("member"), v.literal("classifier")),
		status: v.union(
			v.literal("open"),
			v.literal("actioned"),
			v.literal("dismissed")
		),
		/** Kept past their account: deleting it can't take back what was reported (ADR 0016). */
		subjectProfileId: v.id("emotional_profiles"),
	})
		.index("by_item_and_status", ["itemId", "status"])
		.index("by_item_source_and_reason", ["itemId", "source", "reason"])
		.index("by_reporter_and_clientId", ["reporterProfileId", "clientId"])
		.index("by_reporter_subject_conversation_and_raisedAt", [
			"reporterProfileId",
			"subjectProfileId",
			"conversationId",
			"raisedAt",
		])
		/** What was said, but for the words. */
		.index("by_reporter_status_and_said", [
			"reporterProfileId",
			"status",
			"subjectProfileId",
			"conversationId",
			"itemId",
			"latestItemId",
			"reason",
		])
		.index("by_purgeAfter", ["purgeAfter"])
		.index("by_resolvedAt", ["resolvedAt"])
		.index("by_status_priority_and_createdAt", [
			"status",
			"priority",
			"createdAt",
		])
		.index("by_subject_and_createdAt", ["subjectProfileId", "createdAt"])
		.index("by_subject_status_and_resolvedAt", [
			"subjectProfileId",
			"status",
			"resolvedAt",
		])
		.index("by_subject_status_countedFrom_and_createdAt", [
			"subjectProfileId",
			"status",
			"countedFrom",
			"createdAt",
		]),

	/** Every `restrict` row is a strike, unless it was lifted (`sanctions.ts`). */
	moderation_restrictions: defineTable({
		/** When the deletion of their account came to it. The daily sweep does the rest. */
		accountDeletedAt: v.optional(v.number()),
		/** `auto`: two reports of them were upheld within 90 days. */
		by: v.union(v.literal("staff"), v.literal("auto")),
		/** The Clerk id of the staff member. None on an automatic one. */
		byClerkUserId: v.optional(v.string()),
		createdAt: v.number(),
		/** `until`, or infinity on a ban without one: those in force are all the ones past now. */
		endsAt: v.optional(v.number()),
		kind: v.union(v.literal("restrict"), v.literal("ban")),
		liftedAt: v.optional(v.number()),
		/** Only wakes the screens they have open (`restrictionOver.ts`): never what says it is over. */
		overAt: v.optional(v.number()),
		profileId: v.id("emotional_profiles"),
		/** The report it came from. */
		reportId: v.optional(v.id("moderation_reports")),
		/** On a ban that came back with a new account: the one it came from (`returning.ts`). */
		returnOf: v.optional(v.id("moderation_restrictions")),
		/** On a ban, as its account goes: how reading its sign-ins went (`banRecord.ts`). */
		signInsRead: v.optional(
			v.object({ at: v.number(), isDone: v.boolean(), tries: v.number() })
		),
		/** None on a ban, but for one of a deleted account or that came back: its year. */
		until: v.optional(v.number()),
	})
		.index("by_accountDeletedAt", ["accountDeletedAt"])
		.index("by_liftedAt_and_endsAt", ["liftedAt", "endsAt"])
		.index("by_profile_and_accountDeletedAt", ["profileId", "accountDeletedAt"])
		.index("by_profile_and_createdAt", ["profileId", "createdAt"])
		.index("by_returnOf", ["returnOf", "profileId"]),

	/** When someone's sign-ins were last held against those codes (`returning.ts`). */
	moderation_sign_in_checks: defineTable({
		askedAt: v.number(),
		profileId: v.id("emotional_profiles"),
		tries: v.optional(v.number()),
		/** On a new account nobody could check yet: chat is closed until then, at the latest. */
		waitsUntil: v.optional(v.number()),
	}).index("by_profile", ["profileId"]),

	/**
	 * What staff may read of a chat (ADR 0016): copied as it was reported, never changed after, and
	 * naming nobody but as the chat did. One a report, but for the check's, which adds another when
	 * it hears the same in an edit (`snapshots.ts`), and for a worry past its limit, which has none
	 * unless staff are told of it (`reports.ts`).
	 */
	moderation_snapshots: defineTable({
		/** On the check's: the edit whose words it was about. */
		editId: v.optional(v.id("chat_edits")),
		frozenAt: v.number(),
		/** In the chat's own order. None when nobody had written yet. */
		items: v.array(
			v.object({
				by: v.object({ name: v.string(), role: memberRoleValidator }),
				deletedAt: v.optional(v.number()),
				editedAt: v.optional(v.number()),
				hiddenAt: v.optional(v.number()),
				/** Only the start of `text` is here. */
				isCut: v.optional(v.boolean()),
				/** It had more versions than are here. */
				isMissingRevisions: v.optional(v.boolean()),
				isReported: v.boolean(),
				/** By the person reported. */
				isSubject: v.boolean(),
				/** What it said before that, the newest first. */
				revisions: v.array(
					v.object({
						isCut: v.optional(v.boolean()),
						reason: removedReasonValidator,
						removedAt: v.number(),
						text: v.string(),
					})
				),
				sentAt: v.number(),
				seq: v.number(),
				/** What it said then, or last said. Empty once that is no longer held. */
				text: v.string(),
			})
		),
		/** A Xolacer's page as it was, on a report made from it. */
		page: v.optional(
			v.object({
				bio: v.string(),
				name: v.string(),
				photoUrl: v.optional(v.string()),
				specialties: v.array(specialtyValidator),
			})
		),
		/** 30 days after its report was closed. None while that is open. */
		purgeAfter: v.optional(v.number()),
		reportId: v.id("moderation_reports"),
	})
		.index("by_purgeAfter", ["purgeAfter"])
		.index("by_report_and_edit", ["reportId", "editId"])
		.index("by_report_and_purgeAfter", ["reportId", "purgeAfter"]),

	/** One row per check result, of a message or an edit of one, and one for a release no check decided. */
	moderation_verdicts: defineTable({
		...findingsFields,
		at: v.number(),
		conversationId: v.id("chat_conversations"),
		/** What it did to the message; `none` when it left it, or came second. */
		decision: v.union(
			v.literal("release"),
			v.literal("block"),
			v.literal("none")
		),
		/** On an edit's: the message's own have none. */
		editId: v.optional(v.id("chat_edits")),
		itemId: v.id("chat_items"),
		/** It came after the message was released. */
		late: v.optional(v.boolean()),
		source: verdictSourceValidator,
	})
		.index("by_conversation", ["conversationId"])
		.index("by_item_and_edit", ["itemId", "editId"]),
};
