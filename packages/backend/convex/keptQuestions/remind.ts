import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	mutation,
	type QueryCtx,
} from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { cameBackSince } from "../memory/checkIns";
import { routingOrder } from "../outreach/channels";
import {
	channelIneligibility,
	intentAllowed,
	loadNotifications,
} from "../outreach/router";
import type { OutreachChannel, SuppressedReason } from "../outreach/validators";
import { heldBack } from "./hold";
import { askable, keptBy } from "./offer";
import { keptQuestionsEnabled } from "./switch";

const DAY_MS = 86_400_000;
const REMIND_AFTER_MS = 3 * DAY_MS;
const CLEAR_BEFORE_MS = DAY_MS + 3_600_000;

/**
 * What the reminder says, by how they like to be reached. A lock screen shows it, so it
 * names neither the question nor a feeling (#1393).
 */
export const REMINDER_LINES = {
	direct: "You asked for a reminder. The question you kept is waiting.",
	quiet: "The question you kept is here.",
	warm: "You asked me to remind you: the question you kept is here, whenever you're ready.",
} as const satisfies Record<
	NonNullable<Doc<"preferences">["notifications"]["reach"]>,
	string
>;

const dedupeKeyOf = (keptId: Id<"kept_questions">) => `kept_question:${keptId}`;

/** Where a reminder could reach them now. A phone that refuses notifications is the app's to know. */
export async function reminderChannels(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">
): Promise<OutreachChannel[]> {
	const input = {
		emotionalProfileId: profile._id,
		intent: "kept_question",
	} as const;
	const notifications = await loadNotifications(ctx, profile._id);
	if (!intentAllowed(input.intent, notifications)) {
		return [];
	}
	const open: OutreachChannel[] = [];
	for (const channel of routingOrder(notifications)) {
		if (
			(await channelIneligibility(
				ctx,
				channel,
				input,
				profile,
				notifications
			)) === null
		) {
			open.push(channel);
		}
	}
	return open;
}

/** What became of this question's reminder, once its time came. Null until then. */
const routed = (
	ctx: QueryCtx,
	keptId: Id<"kept_questions">
): Promise<Doc<"outreach"> | null> =>
	ctx.db
		.query("outreach")
		.withIndex("by_dedupe", (q) => q.eq("dedupeKey", dedupeKeyOf(keptId)))
		.first();

/**
 * Whether asking for one now would bring one: a question gets one at most, it takes three
 * days, and only someone who hasn't come back is reminded.
 */
export async function remindable(
	ctx: QueryCtx,
	kept: Doc<"kept_questions">,
	now: number
): Promise<boolean> {
	return (
		keptQuestionsEnabled() &&
		now + REMIND_AFTER_MS < kept.expiresAt &&
		(await routed(ctx, kept._id)) === null &&
		!(await cameBackSince(ctx, kept.emotionalProfileId, kept.keptAt))
	);
}

/**
 * Turns the one reminder on or off for the question this session kept. By its session, so
 * a choice made offline works right behind the keep it follows.
 */
export const choose = mutation({
	args: {
		/** Whose call it is, as in `keep.ts`. */
		clerkUserId: v.optional(v.string()),
		on: v.boolean(),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, { clerkUserId, on, sessionId }) => {
		const { identity, profile } = await requireAuth(ctx);
		if (clerkUserId && clerkUserId !== identity.subject) {
			return null;
		}
		const kept = await keptBy(ctx, profile._id);
		if (kept?.sessionId !== sessionId || on === (kept.remindAt !== undefined)) {
			return null;
		}
		if (!on) {
			await ctx.db.patch("kept_questions", kept._id, { remindAt: undefined });
			return null;
		}
		const now = Date.now();
		if (await remindable(ctx, kept, now)) {
			const remindAt = now + REMIND_AFTER_MS;
			await ctx.db.patch("kept_questions", kept._id, { remindAt });
			await ctx.scheduler.runAt(remindAt, internal.keptQuestions.remind.send, {
				keptId: kept._id,
			});
		}
		return null;
	},
	returns: v.null(),
});

/** Why the reminder for this question mustn't go now, or null. Asked again as it is sent. */
export async function reminderHeld(
	ctx: QueryCtx,
	keptId: Id<"kept_questions">,
	now: number
): Promise<SuppressedReason | null> {
	const kept = await ctx.db.get("kept_questions", keptId);
	if (
		!(kept && keptQuestionsEnabled() && (await askable(ctx, kept.questionId)))
	) {
		return "moment_passed";
	}
	if (kept.remindAt === undefined) {
		return "toggle_off";
	}
	if (await cameBackSince(ctx, kept.emotionalProfileId, kept.keptAt)) {
		return "came_back";
	}
	return (await heldBack(ctx, kept.emotionalProfileId, now))
		? "escalation_active"
		: null;
}

/** When the reminder they asked for goes, or null once it can't or has. */
export async function reminderWaiting(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	kept: Doc<"kept_questions">,
	now: number
): Promise<number | null> {
	const { _id, remindAt } = kept;
	if (
		remindAt === undefined ||
		remindAt <= now ||
		(await reminderHeld(ctx, _id, now)) ||
		(await reminderChannels(ctx, profile)).length === 0
	) {
		return null;
	}
	// Routed, it waits only for their quiet hours to end.
	const outreach = await routed(ctx, _id);
	const waits =
		!outreach ||
		(outreach.outcome === "queued" && outreach.sendAt !== undefined);
	return waits ? remindAt : null;
}

/**
 * Their reminder goes within a day, so a nudge nobody asked for lets it have the one
 * notification that day allows. An hour over, for a nudge still being written. One that
 * can't go holds nothing back.
 */
export async function reminderDueSoon(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
): Promise<boolean> {
	const kept = await keptBy(ctx, profile._id);
	const remindAt = kept && (await reminderWaiting(ctx, profile, kept, now));
	return remindAt !== null && remindAt <= now + CLEAR_BEFORE_MS;
}

/** Three days on. Once a question, whatever became of it: held, it isn't tried again. */
export const send = internalMutation({
	args: { keptId: v.id("kept_questions") },
	handler: async (ctx, { keptId }) => {
		const now = Date.now();
		const kept = await ctx.db.get("kept_questions", keptId);
		// Turned off and on again since: a later run has it.
		if (!kept?.remindAt || kept.remindAt > now) {
			return null;
		}
		if (await reminderHeld(ctx, keptId, now)) {
			return null;
		}
		const { emotionalProfileId } = kept;
		const reach =
			(await loadNotifications(ctx, emotionalProfileId))?.reach ?? "warm";
		const { outreachId } = await ctx.runMutation(
			internal.outreach.enqueue.enqueue,
			{
				content: { body: REMINDER_LINES[reach] },
				dedupeKey: dedupeKeyOf(keptId),
				emotionalProfileId,
				intent: "kept_question",
				moment: { keptId, kind: "kept_question" },
				provenance: { reachUsed: reach, triggerReason: "kept_question" },
			}
		);
		// Waiting for the quiet window to end: until then they can still turn it off.
		const sendAt = (await ctx.db.get("outreach", outreachId))?.sendAt;
		if (sendAt !== undefined) {
			await ctx.db.patch("kept_questions", keptId, { remindAt: sendAt });
		}
		return null;
	},
	returns: v.null(),
});
