import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { type MutationCtx, mutation, query } from "./_generated/server";
import { requireAuth } from "./lib/auth";
import { rateLimiter } from "./lib/rateLimits";
import { ERROR_CODES, FEEDBACK_MAX_CHARS } from "./lib/shared";
import { posthog } from "./posthog";
import { scheduleFeedbackAlert } from "./productFeedback/alert";

const MAX_LENGTH = FEEDBACK_MAX_CHARS;

const kindValidator = v.union(
	v.literal("bug"),
	v.literal("idea"),
	v.literal("concern")
);
type Kind = "bug" | "idea" | "concern";

export const contextValidator = v.object({
	appVersion: v.string(),
	buildNumber: v.optional(v.string()),
	channel: v.optional(v.string()),
	platform: v.string(),
	route: v.string(),
	themeName: v.string(),
	updateId: v.optional(v.string()),
});

const OLD_SETTINGS_CONTEXT = {
	appVersion: "unknown",
	platform: "unknown",
	route: "settings",
	themeName: "unknown",
} as const;

export const insertOldSettingsFeedback = (
	ctx: MutationCtx,
	note: {
		createdAt: number;
		emotionalProfileId: Id<"emotional_profiles"> | undefined;
		text: string;
	}
) =>
	ctx.db.insert("product_feedback", {
		...note,
		context: OLD_SETTINGS_CONTEXT,
		kind: "general",
		status: "new",
	});

const bucketFor = (kind: Kind) =>
	kind === "concern" ? "concernReport" : "productFeedback";

const RATE_LIMIT_MESSAGE: Record<Kind, string> = {
	bug: "You're sending feedback too fast. Try again shortly.",
	concern:
		"You've reached today's report limit. If this is urgent, email support@xolaceinc.com and a human will pick it up.",
	idea: "You're sending feedback too fast. Try again shortly.",
};

/**
 * Whether the current user can still submit feedback of this kind (rate-limit
 * check without consuming a token).
 *
 * `kind` is optional so clients built before concerns existed keep checking the
 * feedback bucket they were written against.
 */
export const canSubmit = query({
	args: { kind: v.optional(kindValidator) },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const { ok } = await rateLimiter.check(ctx, bucketFor(args.kind ?? "bug"), {
			key: profile._id,
		});
		return ok;
	},
});

/**
 * Submit a bug report, an idea, or a concern about a person.
 *
 * A concern carries the subject's profile id and, when raised inside a thread,
 * the conversation id. No display name is accepted or stored.
 *
 * `mayContact` is the sender's answer to "May we email you about this?"; builds
 * before it don't send one, which reads as no.
 */
export const submit = mutation({
	args: {
		context: contextValidator,
		conversationId: v.optional(v.id("xolacer_conversations")),
		kind: kindValidator,
		mayContact: v.optional(v.boolean()),
		subjectProfileId: v.optional(v.id("emotional_profiles")),
		text: v.string(),
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);

		const { ok } = await rateLimiter.limit(ctx, bucketFor(args.kind), {
			key: profile._id,
		});
		if (!ok) {
			throw new ConvexError({
				code: ERROR_CODES.rateLimited,
				kind: args.kind,
				message: RATE_LIMIT_MESSAGE[args.kind],
			});
		}

		const text = args.text.trim();
		if (text.length === 0 || text.length > MAX_LENGTH) {
			throw new Error("Feedback text must be 1–1000 characters.");
		}

		const feedbackId = await ctx.db.insert("product_feedback", {
			context: args.context,
			conversationId: args.conversationId,
			createdAt: Date.now(),
			emotionalProfileId: profile._id,
			kind: args.kind,
			...(args.mayContact !== undefined && { mayContact: args.mayContact }),
			status: "new",
			subjectProfileId: args.subjectProfileId,
			text,
		});
		await scheduleFeedbackAlert(ctx, feedbackId);

		if (args.kind === "concern") {
			await captureConcernSubmitted(
				ctx,
				profile._id,
				args.subjectProfileId !== undefined
			);
			if (args.subjectProfileId) {
				await ctx.scheduler.runAfter(
					0,
					internal.productFeedbackFlags.flagSubjectOnStream,
					{
						reporterProfileId: profile._id,
						subjectProfileId: args.subjectProfileId,
					}
				);
			}
		}

		return null;
	},
});

async function captureConcernSubmitted(
	ctx: MutationCtx,
	distinctId: Id<"emotional_profiles">,
	hasSubject: boolean
) {
	try {
		await posthog.capture(ctx, {
			distinctId,
			event: "concern_report_submitted",
			properties: { hasSubject },
		});
	} catch (error) {
		console.error("concern_report_submitted capture failed", error);
	}
}
