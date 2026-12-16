/**
 * Admin's escalation events (#992): the review queue, one event, and mark
 * reviewed. Every public function is an admin function: Convex refuses
 * anyone without the admin role.
 *
 * Staff see what the safeguard recorded and never the person's words: an
 * event holds categories, scores and the resources shown, nothing they
 * wrote. One event (`get`) also says whose it is: the profile, the Clerk
 * user id and the session, so staff can find the person when a life may
 * depend on it. The list shows none of that. Account deletion strips the
 * profile from the event, so a deleted account reads as no one. The returns
 * validators are the allow-list; don't widen them for a view.
 *
 * A review is final: it records which admin, when, and their notes. Rows
 * from before #772 have no `source` and read as "session".
 */
import {
	paginationOptsValidator,
	paginationResultValidator,
} from "convex/server";
import { ConvexError, v } from "convex/values";
import { mergedStream, stream } from "convex-helpers/server/stream";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { clerkUserIdOf } from "../jobs/clerkUserDeletion";
import { adminMutation, adminQuery } from "../lib/adminAuth";
import { ESCALATION_NOTES_MAX } from "../lib/shared";
import {
	actionTakenValidator,
	escalationSourceValidator,
	triggerTypeValidator,
} from "../lib/validators";
import schema from "../schema";

/** Bad input from the admin app: no `ERROR_CODES` entry fits an admin-only refusal. */
const invalid = (message: string) =>
	new ConvexError({ code: "invalid_args", message });

const reviewValidator = v.union(v.literal("unreviewed"), v.literal("reviewed"));

const userResponseValidator =
	schema.tables.escalation_events.validator.fields.userResponse;

const rowValidator = v.object({
	_id: v.id("escalation_events"),
	actionTaken: actionTakenValidator,
	createdAt: v.number(),
	review: reviewValidator,
	source: escalationSourceValidator,
	triggerConfidence: v.number(),
	triggerType: triggerTypeValidator,
});

const rowOf = (row: Doc<"escalation_events">) => ({
	_id: row._id,
	actionTaken: row.actionTaken,
	createdAt: row.createdAt,
	review: row.reviewedByHuman ? ("reviewed" as const) : ("unreviewed" as const),
	source: row.source ?? "session",
	triggerConfidence: row.triggerConfidence,
	triggerType: row.triggerType,
});

const eventValidator = v.object({
	...rowValidator.fields,
	/** The person's Clerk user id: their account, and how to reach them. */
	clerkUserId: v.optional(v.string()),
	/** The person; absent once they deleted their account. */
	profileId: v.optional(v.id("emotional_profiles")),
	/** The resources' labels: what the person was shown, not how to reach them. */
	resourcesPresented: v.array(v.string()),
	reviewedAt: v.optional(v.number()),
	reviewedBy: v.optional(v.string()),
	reviewerNotes: v.optional(v.string()),
	/** The session it was raised in; absent for a channel, letter, piece or gift. */
	sessionId: v.optional(v.id("sessions")),
	/** Scores and categories only, never the person's words (schema policy). */
	triggerEvidence: v.string(),
	userResponse: userResponseValidator,
});

const eventOf = (
	row: Doc<"escalation_events">,
	clerkUserId: string | null
) => ({
	...rowOf(row),
	...(clerkUserId !== null && { clerkUserId }),
	...(row.emotionalProfileId !== undefined && {
		profileId: row.emotionalProfileId,
	}),
	resourcesPresented: row.resourcesPresented.map((r) =>
		typeof r === "string" ? r : r.label
	),
	...(row.reviewedAt !== undefined && { reviewedAt: row.reviewedAt }),
	...(row.reviewedBy !== undefined && { reviewedBy: row.reviewedBy }),
	...(row.reviewerNotes !== undefined && { reviewerNotes: row.reviewerNotes }),
	...(row.sessionId !== undefined && { sessionId: row.sessionId }),
	triggerEvidence: row.triggerEvidence,
	...(row.userResponse !== undefined && { userResponse: row.userResponse }),
});

/**
 * One event, or null when there's none. Takes the id as a string, straight
 * from the admin URL, so a mistyped one reads as not found.
 */
export const get = adminQuery({
	args: { eventId: v.string() },
	handler: async (ctx, args) => {
		const eventId = ctx.db.normalizeId("escalation_events", args.eventId);
		const row = eventId && (await ctx.db.get("escalation_events", eventId));
		if (!row) {
			return null;
		}
		const profileId = row.emotionalProfileId;
		const user =
			profileId &&
			(await ctx.db
				.query("users")
				.withIndex("by_emotional_profile", (q) =>
					q.eq("emotionalProfileId", profileId)
				)
				.first());
		return eventOf(row, user ? clerkUserIdOf(user.tokenIdentifier) : null);
	},
	returns: v.union(v.null(), eventValidator),
});

type Review = typeof reviewValidator.type;

/** Every event under the filter, newest first. */
function eventStream(ctx: QueryCtx, review: Review | undefined) {
	const db = stream(ctx.db, schema);
	const flags = review === undefined ? [false, true] : [review === "reviewed"];
	return mergedStream(
		flags.map((reviewed) =>
			db
				.query("escalation_events")
				.withIndex("by_review_status", (q) => q.eq("reviewedByHuman", reviewed))
				.order("desc")
		),
		["createdAt"]
	);
}

/** Escalation events, newest first, a page at a time, by review state. */
export const list = adminQuery({
	args: {
		paginationOpts: paginationOptsValidator,
		review: v.optional(reviewValidator),
	},
	handler: async (ctx, { paginationOpts, review }) => {
		const result = await eventStream(ctx, review).paginate(paginationOpts);
		return { ...result, page: result.page.map(rowOf) };
	},
	returns: paginationResultValidator(rowValidator),
});

/**
 * Marks an event reviewed, recording which admin, when and their notes
 * (trimmed; empty means none). An event already reviewed is left as it was
 * and answers `changed: false`, so a double click or a second admin keeps
 * the first review.
 */
export const markReviewed = adminMutation({
	args: {
		eventId: v.id("escalation_events"),
		notes: v.optional(v.string()),
	},
	handler: async (ctx, { eventId, notes }) => {
		const row = await ctx.db.get("escalation_events", eventId);
		if (!row) {
			throw invalid("No escalation event with that id");
		}
		const trimmed = notes?.trim() ?? "";
		if (trimmed.length > ESCALATION_NOTES_MAX) {
			throw invalid(`Notes are ${ESCALATION_NOTES_MAX} characters at most`);
		}
		if (row.reviewedByHuman) {
			return { changed: false };
		}
		await ctx.db.patch("escalation_events", eventId, {
			reviewedAt: Date.now(),
			reviewedBy: ctx.identity.subject,
			reviewedByHuman: true,
			...(trimmed && { reviewerNotes: trimmed }),
		});
		return { changed: true };
	},
	returns: v.object({ changed: v.boolean() }),
});
