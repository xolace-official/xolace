import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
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
		if (
			kept?.sessionId !== sessionId ||
			on === (kept.remindAt !== undefined) ||
			(on && !keptQuestionsEnabled())
		) {
			return null;
		}
		if (!on) {
			await ctx.db.patch("kept_questions", kept._id, { remindAt: undefined });
			return null;
		}
		const remindAt = Date.now() + REMIND_AFTER_MS;
		if (remindAt < kept.expiresAt) {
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
	ctx: MutationCtx,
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

/**
 * Their reminder goes within a day, so a nudge nobody asked for lets it have the one
 * notification that day allows. An hour over, for a nudge still being written.
 */
export async function reminderDueSoon(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	now: number
): Promise<boolean> {
	const remindAt = (await keptBy(ctx, profileId))?.remindAt;
	return (
		keptQuestionsEnabled() &&
		remindAt !== undefined &&
		remindAt > now &&
		remindAt <= now + CLEAR_BEFORE_MS
	);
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
				dedupeKey: `kept_question:${keptId}`,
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
