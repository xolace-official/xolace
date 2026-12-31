import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	mutation,
	query,
} from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { hourlyNow, queryNowArg } from "../lib/queryClock";
import { captureKeptQuestion } from "./analytics";
import { heldBack } from "./hold";
import {
	askable,
	calmThroughout,
	keptBy,
	offeredBy,
	replacesOne,
} from "./offer";
import { reminderWaiting } from "./remind";
import { keptQuestionsEnabled } from "./switch";

const DAY_MS = 86_400_000;
export const KEPT_FOR_MS = 14 * DAY_MS;

/**
 * Whose call it is, when the app says: sent once they are back online, one can arrive
 * as the next account.
 */
const clerkUserId = v.optional(v.string());

/**
 * The question waiting for them, or null: held back for a while after a hard session,
 * then back. Its own time is `lapse`'s to end.
 */
export const get = query({
	args: { clerkUserId, now: queryNowArg },
	handler: async (ctx, args) => {
		const { identity, profile } = await requireAuth(ctx);
		if (
			!keptQuestionsEnabled() ||
			(args.clerkUserId && args.clerkUserId !== identity.subject)
		) {
			return null;
		}
		const now = hourlyNow(args.now);
		const kept = await keptBy(ctx, profile._id);
		if (!kept || (await heldBack(ctx, profile._id, now))) {
			return null;
		}
		const question = await askable(ctx, kept.questionId);
		if (!question) {
			return null;
		}
		const remindAt = await reminderWaiting(ctx, profile, kept, now);
		return {
			expiresAt: kept.expiresAt,
			keptId: kept._id,
			...(remindAt !== null && { remindAt }),
			sessionId: kept.sessionId,
			text: question.text,
		};
	},
	returns: v.union(
		v.object({
			expiresAt: v.number(),
			keptId: v.id("kept_questions"),
			/** When the reminder they asked for goes, while it still can. */
			remindAt: v.optional(v.number()),
			sessionId: v.id("sessions"),
			text: v.string(),
		}),
		v.null()
	),
});

/** Keeps the question this session offered, in place of any other. */
export const keep = mutation({
	args: { clerkUserId, sessionId: v.id("sessions") },
	handler: async (ctx, { sessionId, ...args }) => {
		const { identity, profile } = await requireAuth(ctx);
		if (args.clerkUserId && args.clerkUserId !== identity.subject) {
			return null;
		}
		const offer = await offeredBy(ctx, profile._id, sessionId, Date.now());
		const waiting = await keptBy(ctx, profile._id);
		if (!offer || waiting?.sessionId === sessionId) {
			return null;
		}
		const replaced = await replacesOne(ctx, waiting);
		if (waiting) {
			await ctx.db.delete("kept_questions", waiting._id);
		}
		const keptAt = Date.now();
		const expiresAt = keptAt + KEPT_FOR_MS;
		const keptId = await ctx.db.insert("kept_questions", {
			emotionalProfileId: profile._id,
			expiresAt,
			keptAt,
			questionId: offer.question._id,
			sessionId,
		});
		await ctx.scheduler.runAt(expiresAt, internal.keptQuestions.keep.lapse, {
			keptId,
		});
		await captureKeptQuestion(ctx, "kept_question_kept", profile._id, {
			replaced,
		});
		return null;
	},
	returns: v.null(),
});

/** Lets go of this one. Another kept since stays. */
export const letGo = mutation({
	args: { clerkUserId, keptId: v.id("kept_questions") },
	handler: async (ctx, { keptId, ...args }) => {
		const { identity, profile } = await requireAuth(ctx);
		const kept = await ctx.db.get("kept_questions", keptId);
		if (
			kept?.emotionalProfileId !== profile._id ||
			(args.clerkUserId && args.clerkUserId !== identity.subject)
		) {
			return null;
		}
		await ctx.db.delete("kept_questions", keptId);
		await captureKeptQuestion(ctx, "kept_question_let_go", profile._id, {});
		return null;
	},
	returns: v.null(),
});

/** Its 14 days are up. */
export const lapse = internalMutation({
	args: { keptId: v.id("kept_questions") },
	handler: async (ctx, { keptId }) => {
		const kept = await ctx.db.get("kept_questions", keptId);
		if (kept) {
			await ctx.db.delete("kept_questions", keptId);
			await captureKeptQuestion(
				ctx,
				"kept_question_lapsed",
				kept.emotionalProfileId,
				{}
			);
		}
		return null;
	},
	returns: v.null(),
});

/** A reflection opened with it was sent: it has done its work. */
export async function spendKept(
	ctx: MutationCtx,
	{ _id, emotionalProfileId, opening }: Doc<"sessions">
): Promise<void> {
	const keptId =
		opening?.source === "kept" && opening.ref
			? ctx.db.normalizeId("kept_questions", opening.ref)
			: null;
	const kept = keptId && (await ctx.db.get("kept_questions", keptId));
	if (kept && kept.emotionalProfileId === emotionalProfileId) {
		await ctx.db.delete("kept_questions", kept._id);
		await ctx.db.patch("sessions", _id, { spentKeptQuestion: true });
	}
}

/** With a mirror to their newest words, none on its way or failed. */
export const MIRRORED: ReadonlySet<Doc<"sessions">["state"]> = new Set([
	"mirror_delivered",
	"confirmed",
	"path_selected",
	"path_in_progress",
]);

/**
 * Counts an answered question as its reflection closes, when nothing more can be said
 * in it: only then is it known to have stayed calm. `session` is as it was just before.
 */
export async function countAnswered(
	ctx: MutationCtx,
	session: Doc<"sessions">
): Promise<void> {
	if (
		session.spentKeptQuestion &&
		MIRRORED.has(session.state) &&
		(await calmThroughout(ctx, session))
	) {
		await captureKeptQuestion(
			ctx,
			"kept_question_answered",
			session.emotionalProfileId,
			{}
		);
	}
}

/** One row a person at most, so one pass always empties it. */
export async function drainKeptQuestions(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<boolean> {
	const kept = await keptBy(ctx, emotionalProfileId);
	if (kept) {
		await ctx.db.delete("kept_questions", kept._id);
	}
	return false;
}
