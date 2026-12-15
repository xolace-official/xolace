import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireAuth, requireSessionOwnership } from "./lib/auth";
import { clientNow, queryNowArg } from "./lib/queryClock";
import { rateLimiter } from "./lib/rateLimits";
import { ERROR_CODES, FEEDBACK_MAX_CHARS } from "./lib/shared";
import { insertOldSettingsFeedback } from "./productFeedback";
import { scheduleFeedbackAlert } from "./productFeedback/alert";

const THROTTLE_MS = 24 * 60 * 60 * 1000;

export const canAskContextual = query({
	// The client's clock, by the hour; the throttle counts a day from it.
	// Builds before it omit it.
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const last = await ctx.db
			.query("feedback")
			.withIndex("by_profile_and_type_and_created", (q) =>
				q.eq("emotionalProfileId", profile._id).eq("type", "mood_heavier")
			)
			.order("desc")
			.first();
		if (!last) {
			return true;
		}
		return last.createdAt < clientNow(args.now) - THROTTLE_MS;
	},
	returns: v.boolean(),
});

/** @deprecated Only the old session end's "not sure" questionnaire read it; Not sure no longer opens a sheet. */
// DEPRECATED(remove-after: app >= first version with the redesigned session end (S3)): Only the old session end's "not sure" questionnaire read it; Not sure no longer opens a sheet.
export const canAskUnsureContextual = query({
	// The client's clock, by the hour; the throttle counts a day from it.
	// Builds before it omit it.
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const last = await ctx.db
			.query("feedback")
			.withIndex("by_profile_and_type_and_created", (q) =>
				q.eq("emotionalProfileId", profile._id).eq("type", "mood_unsure")
			)
			.order("desc")
			.first();
		if (!last) {
			return true;
		}
		return last.createdAt < clientNow(args.now) - THROTTLE_MS;
	},
	returns: v.boolean(),
});

/** @deprecated Only Settings' old feedback dialog read it; Settings now opens the feedback sheet, which checks `productFeedback.canSubmit` (#1068). */
// DEPRECATED(remove-after: app >= first version whose Settings opens the feedback sheet, #1068): only Settings' old dialog reads it; use productFeedback.canSubmit.
export const canSubmitGeneral = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const { ok } = await rateLimiter.check(ctx, "generalFeedback", {
			key: profile._id,
		});
		return ok;
	},
	returns: v.boolean(),
});

export const submit = mutation({
	args: {
		selectedOption: v.optional(v.string()),
		sessionId: v.optional(v.id("sessions")),
		text: v.optional(v.string()),
		turnIndex: v.optional(v.number()),
		type: v.union(
			v.literal("general"),
			v.literal("mood_heavier"),
			v.literal("mood_unsure"),
			v.literal("mirror_miss"),
			v.literal("gave_up")
		),
	},
	handler: async (ctx, args) => {
		const { profile } = args.sessionId
			? await requireSessionOwnership(ctx, args.sessionId)
			: await requireAuth(ctx);

		// DEPRECATED(remove-after: app >= first version whose Settings opens the feedback sheet, #1068): only older builds send `general`. It's product feedback (ADR 0010): same checks and budget as before, then saved there and the inbox told, like any other item.
		if (args.type === "general") {
			if (!args.text?.trim()) {
				throw new Error("Text is required for general feedback");
			}
			if (args.text.length > FEEDBACK_MAX_CHARS) {
				throw new Error(`Text exceeds ${FEEDBACK_MAX_CHARS} character limit`);
			}
			const { ok } = await rateLimiter.limit(ctx, "generalFeedback", {
				key: profile._id,
			});
			if (!ok) {
				throw new ConvexError({
					code: ERROR_CODES.rateLimited,
					message: "Feedback rate limit reached",
				});
			}
			const feedbackId = await insertOldSettingsFeedback(ctx, {
				createdAt: Date.now(),
				emotionalProfileId: profile._id,
				text: args.text.trim(),
			});
			await scheduleFeedbackAlert(ctx, feedbackId);
			return "ok";
		}

		// Per-type required field validation
		if (args.type === "mirror_miss") {
			if (!args.sessionId) {
				throw new Error("sessionId is required for mirror_miss feedback");
			}
			if (args.turnIndex === undefined) {
				throw new Error("turnIndex is required for mirror_miss feedback");
			}
			if (!args.selectedOption) {
				throw new Error("selectedOption is required for mirror_miss feedback");
			}
			if (args.text && args.text.length > 100) {
				throw new Error("Text exceeds 100 character limit");
			}
		}
		if (args.type === "mood_unsure") {
			if (!args.selectedOption) {
				throw new Error("selectedOption is required for mood_unsure feedback");
			}
			if (args.text && args.text.length > 300) {
				throw new Error("Text exceeds 300 character limit");
			}
		}
		if (args.type === "gave_up") {
			if (!args.sessionId) {
				throw new Error("sessionId is required for gave_up feedback");
			}
			if (!args.selectedOption) {
				throw new Error("selectedOption is required for gave_up feedback");
			}
		}
		if (args.type === "mood_heavier" && args.text && args.text.length > 300) {
			throw new Error("Text exceeds 300 character limit");
		}

		// Server-side throttle for mood_unsure — silent no-op on race condition
		if (args.type === "mood_unsure") {
			const last = await ctx.db
				.query("feedback")
				.withIndex("by_profile_and_type_and_created", (q) =>
					q.eq("emotionalProfileId", profile._id).eq("type", "mood_unsure")
				)
				.order("desc")
				.first();
			if (last && last.createdAt >= Date.now() - THROTTLE_MS) {
				return null;
			}
		}

		// Server-side throttle for mood_heavier — silent no-op on race condition
		if (args.type === "mood_heavier") {
			const last = await ctx.db
				.query("feedback")
				.withIndex("by_profile_and_type_and_created", (q) =>
					q.eq("emotionalProfileId", profile._id).eq("type", "mood_heavier")
				)
				.order("desc")
				.first();
			if (last && last.createdAt >= Date.now() - THROTTLE_MS) {
				return null;
			}
		}

		await ctx.db.insert("feedback", {
			createdAt: Date.now(),
			emotionalProfileId: profile._id,
			selectedOption: args.selectedOption,
			sessionId: args.sessionId,
			text: args.text,
			turnIndex: args.turnIndex,
			type: args.type,
		});

		return "ok";
	},
	returns: v.union(v.literal("ok"), v.null()),
});
