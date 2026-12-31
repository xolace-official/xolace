import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	mutation,
	type QueryCtx,
	query,
} from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { hourlyNow, queryNowArg } from "../lib/queryClock";
import { placeFor } from "../openingQuestions/order";
import { outreachChannelValidator } from "../outreach/validators";
import { captureKeptQuestion } from "./analytics";
import { heldBack } from "./hold";
import { remindable, reminderChannels, reminderWaiting } from "./remind";
import { keptQuestionsEnabled } from "./switch";

type Level = Doc<"sessions">["safeguardLevel"];

/** Read, and as neither elevated nor crisis. One nobody read may have been either. */
const isCalm = (level: Level) => level === "none" || level === "gentle";

/** Whether all of it was read, and none of it, even for a while, as heavy. */
export async function calmThroughout(
	ctx: QueryCtx,
	session: Doc<"sessions">
): Promise<boolean> {
	if (
		session.escalationTriggered === true ||
		session.flagLoweredAt !== undefined ||
		session.wordsUnread === true ||
		!isCalm(session.safeguardLevel)
	) {
		return false;
	}
	const reading = await ctx.db
		.query("emotional_metadata")
		.withIndex("by_session", (q) => q.eq("sessionId", session._id))
		.unique();
	return reading !== null && isCalm(reading.safeguardLevel ?? "none");
}

/** Whether this is a finished, calm reflection that opened no follow-up, at a calm time. */
const mayOffer = async (
	ctx: QueryCtx,
	session: Doc<"sessions">,
	now: number
): Promise<boolean> =>
	session.state === "completed" &&
	session.entryType !== "talk" &&
	session.kept !== false &&
	session.requiresFollowUp !== true &&
	!session.followUpWorkflowId &&
	(await calmThroughout(ctx, session)) &&
	!(await heldBack(ctx, session.emotionalProfileId, now));

export const keptBy = (
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">
) =>
	ctx.db
		.query("kept_questions")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.unique();

/** A question staff have since switched off is no longer asked, kept or not. */
export async function askable(
	ctx: QueryCtx,
	questionId: Id<"opening_questions">
): Promise<Doc<"opening_questions"> | null> {
	const question = await ctx.db.get("opening_questions", questionId);
	return question?.active ? question : null;
}

/** Whether keeping another takes the place of one they can still see. */
export const replacesOne = async (
	ctx: QueryCtx,
	waiting: Doc<"kept_questions"> | null
): Promise<boolean> =>
	waiting !== null && (await askable(ctx, waiting.questionId)) !== null;

/** The question this session of theirs offers, or null. */
export async function offeredBy(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions">,
	now: number
): Promise<{
	question: Doc<"opening_questions">;
	session: Doc<"sessions">;
} | null> {
	const session = keptQuestionsEnabled()
		? await ctx.db.get("sessions", sessionId)
		: null;
	if (
		session?.emotionalProfileId !== emotionalProfileId ||
		!session.comeBackQuestionId ||
		!(await mayOffer(ctx, session, now))
	) {
		return null;
	}
	const question = await askable(ctx, session.comeBackQuestionId);
	return question && { question, session };
}

/**
 * Picks the question a finished reflection offers. Runs once it is settled whether the
 * session opened a follow-up (`followUps.startFollowUpWorkflow`), which goes first. Not
 * the one already waiting for them, nor the one they just answered.
 */
export const settle = internalMutation({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, { sessionId }) => {
		const session = await ctx.db.get("sessions", sessionId);
		if (
			!(session && keptQuestionsEnabled()) ||
			session.comeBackQuestionId ||
			!(await mayOffer(ctx, session, Date.now()))
		) {
			return null;
		}
		const waiting = await keptBy(ctx, session.emotionalProfileId);
		const answered =
			session.opening?.source === "kept" ? session.opening.text : null;
		// Bounded by how many questions staff wrote.
		const questions = await ctx.db
			.query("opening_questions")
			.withIndex("by_comeBack_and_active", (q) =>
				q.eq("comeBack", true).eq("active", true)
			)
			.collect();
		const [picked] = questions
			.filter((q) => q._id !== waiting?.questionId && q.text !== answered)
			.sort((a, b) => placeFor(sessionId, a._id) - placeFor(sessionId, b._id));
		if (picked) {
			await ctx.db.patch("sessions", sessionId, {
				comeBackQuestionId: picked._id,
			});
		}
		return null;
	},
	returns: v.null(),
});

/** What the end of this reflection offers to keep, or null when it offers nothing. */
export const get = query({
	args: {
		/** Who is asking: as an account changes, a phone can still hold the last answer. */
		clerkUserId: v.optional(v.string()),
		now: queryNowArg,
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, { clerkUserId, now, sessionId }) => {
		const { identity, profile } = await requireAuth(ctx);
		if (clerkUserId && clerkUserId !== identity.subject) {
			return null;
		}
		const hour = hourlyNow(now);
		const offer = await offeredBy(ctx, profile._id, sessionId, hour);
		if (!offer) {
			return null;
		}
		const waiting = await keptBy(ctx, profile._id);
		const kept = waiting?.sessionId === sessionId;
		return {
			kept,
			remindable: !kept || (await remindable(ctx, waiting, hour)),
			remindBy: await reminderChannels(ctx, profile),
			reminder:
				kept && (await reminderWaiting(ctx, profile, waiting, hour)) !== null,
			replaces: !kept && (await replacesOne(ctx, waiting)),
			text: offer.question.text,
		};
	},
	returns: v.union(
		v.object({
			kept: v.boolean(),
			/** Asking for one would still bring one. */
			remindable: v.boolean(),
			/** Where a reminder could reach them. None: one can't be offered. */
			remindBy: v.array(outreachChannelValidator),
			/** They asked for one, and it can still go. */
			reminder: v.boolean(),
			replaces: v.boolean(),
			text: v.string(),
		}),
		v.null()
	),
});

/** They saw the offer. Counted once a session. */
export const markShown = mutation({
	args: { clerkUserId: v.optional(v.string()), sessionId: v.id("sessions") },
	handler: async (ctx, { clerkUserId, sessionId }) => {
		const { identity, profile } = await requireAuth(ctx);
		if (clerkUserId && clerkUserId !== identity.subject) {
			return null;
		}
		const offer = await offeredBy(ctx, profile._id, sessionId, Date.now());
		if (offer && offer.session.comeBackOfferedAt === undefined) {
			await ctx.db.patch("sessions", sessionId, {
				comeBackOfferedAt: Date.now(),
			});
			await captureKeptQuestion(ctx, "kept_question_offered", profile._id, {});
		}
		return null;
	},
	returns: v.null(),
});
