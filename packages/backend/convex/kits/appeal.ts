import { type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import {
	internalMutation,
	internalQuery,
	type QueryCtx,
} from "../_generated/server";
import type { AgeSubject } from "../age/status";
import { requireAuth } from "../lib/auth";
import { rateLimiter } from "../lib/rateLimits";
import { KIT_REVIEW } from "../lib/shared";
import { beingErased } from "../memory/items";
import { closed, done, refused } from "./installItems";
import { appealable } from "./reviews";
import { makerRefusal, oneWaiting } from "./submission";
import { kitsEnabled } from "./switch";

/**
 * Asking for another look at a rejection (#1245, #1193): once, even when they
 * take it back, with a note for
 * the reviewer, who can't be the one who rejected it (`../admin/kits.ts`). It's
 * the same version with the same credit, so nothing but the note is read again.
 */

const refusals = [
	v.literal("closed"),
	v.literal("too_many"),
	v.literal("age_required"),
	v.literal("age_restricted"),
	v.literal("maker_paused"),
	v.literal("one_waiting"),
] as const;

const refusalValidator = v.union(...refusals);

/** The rejection to appeal, or why not: `closed` when there's none they may. */
async function toAppeal(
	ctx: QueryCtx,
	maker: AgeSubject,
	kitId: string,
	now: number
): Promise<
	| { kit: Doc<"kits">; rejection: Doc<"kit_reviews"> }
	| { code: Infer<typeof refusalValidator>; ok: false }
> {
	const id = kitsEnabled() ? ctx.db.normalizeId("kits", kitId) : null;
	const kit = id ? await ctx.db.get("kits", id) : null;
	const rejection =
		kit?.makerUserId === maker.profile._id ? await appealable(ctx, kit) : null;
	if (!(kit && rejection)) {
		return closed;
	}
	// A link asks no one's age, and a pause leaves it open.
	const why =
		rejection.kind === "link_fix" ? null : await makerRefusal(ctx, maker, now);
	if (why) {
		return refused(why);
	}
	return (await oneWaiting(ctx, maker.profile._id))
		? refused("one_waiting")
		: { kit, rejection };
}

/** Which rejection an appeal is of, once nothing but the note can refuse it. */
export const read = internalQuery({
	args: { kitId: v.string(), now: v.number() },
	handler: async (ctx, { kitId, now }) => {
		const { profile, user } = await requireAuth(ctx);
		const found = await toAppeal(ctx, { profile, user }, kitId, now);
		if ("code" in found) {
			return found;
		}
		// Said early; `record` is what counts.
		const { ok } = await rateLimiter.check(ctx, "kitSubmit", {
			key: profile._id,
		});
		return ok
			? { ok: true as const, reviewId: found.rejection._id }
			: refused("too_many");
	},
	returns: v.union(
		v.object({ ok: v.literal(true), reviewId: v.id("kit_reviews") }),
		v.object({ code: refusalValidator, ok: v.literal(false) })
	),
});

/** Puts the appeal in the Queue; everything is asked again, in case it changed meanwhile. */
export const record = internalMutation({
	args: {
		kitId: v.string(),
		note: v.string(),
		/** The rejection `read` answered. */
		reviewId: v.id("kit_reviews"),
	},
	handler: async (ctx, { kitId, note, reviewId }) => {
		const { profile, user } = await requireAuth(ctx);
		const now = Date.now();
		const found = await toAppeal(ctx, { profile, user }, kitId, now);
		if ("code" in found) {
			return found;
		}
		const { kit, rejection } = found;
		if (rejection._id !== reviewId || (await beingErased(ctx, profile._id))) {
			return closed;
		}
		const { ok } = await rateLimiter.limit(ctx, "kitSubmit", {
			key: profile._id,
		});
		if (!ok) {
			return refused("too_many");
		}
		const pendingReviewId = await ctx.db.insert("kit_reviews", {
			appealNote: note,
			appealOf: rejection._id,
			consentVersion: rejection.consentVersion,
			credit: rejection.credit,
			dueAt: now + KIT_REVIEW.dueMs,
			enteredBy: rejection.enteredBy,
			kind: rejection.kind,
			kitId: kit._id,
			makerType: rejection.makerType,
			makerUserId: profile._id,
			state: "waiting",
			submittedAt: now,
			versionId: rejection.versionId,
		});
		await ctx.db.patch("kits", kit._id, { pendingReviewId });
		return done;
	},
	returns: v.union(
		v.object({ ok: v.literal(true) }),
		v.object({ code: refusalValidator, ok: v.literal(false) })
	),
});

/**
 * What an appeal answers (`review.appeal`). `closed`: kits are off, or there's no
 * rejection of theirs left to appeal. `invalid`: no note, or one too long.
 * `crisis`: the note reads as one; the app opens the care sheet.
 */
export const appealResult = v.union(
	v.object({ ok: v.literal(true) }),
	v.object({
		code: v.union(...refusals, v.literal("crisis"), v.literal("invalid")),
		ok: v.literal(false),
	})
);
