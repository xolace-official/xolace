import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	internalQuery,
	type QueryCtx,
} from "../_generated/server";
import { adultRefusal } from "../age/gate";
import type { AgeSubject } from "../age/status";
import { requireAuth } from "../lib/auth";
import { rateLimiter } from "../lib/rateLimits";
import { KIT_REVIEW } from "../lib/shared";
import { beingErased } from "../memory/items";
import { captureKit } from "./analytics";
import { closed, done, refused } from "./installItems";
import { allThere } from "./make";
import { ownKit } from "./read";
import { makerPaused } from "./standing";
import { kitsEnabled } from "./switch";
import {
	creditValidator,
	kitItemValidator,
	reviewReasonValidator,
} from "./validators";

/**
 * Whether a kit may go to review, and the row that says it did (#1244). Asked
 * once before its words are checked and again as it's written, since anything
 * may have changed while the check ran.
 */

/**
 * `age_required`: they haven't said when they were born. `age_restricted`:
 * under 18. `maker_paused`: an admin paused their submissions. `one_waiting`:
 * a kit of theirs is in review already. `already_reviewed`: this very version
 * was decided, and it or its credit needs a change first. `rejected`: this kit,
 * or one of theirs it was remixed from, was turned down, for good but for an
 * appeal (#1245). `content_unavailable`: something an item opens is gone.
 */
export const submitRefusalValidator = v.union(
	v.literal("age_required"),
	v.literal("age_restricted"),
	v.literal("maker_paused"),
	v.literal("rejected"),
	v.literal("one_waiting"),
	v.literal("already_reviewed"),
	v.literal("content_unavailable")
);
export type SubmitRefusal = Infer<typeof submitRefusalValidator>;

/** Their kit, off the shelf, in the version they'd send now; null when it isn't theirs to submit. */
export async function kitToSubmit(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	kitId: string
): Promise<{ kit: Doc<"kits">; version: Doc<"kit_versions"> } | null> {
	const id = kitsEnabled() ? ctx.db.normalizeId("kits", kitId) : null;
	return await ownKit(ctx, id ? await ctx.db.get("kits", id) : null, profileId);
}

/** The last one they sent, taken back or not: the credit to start from. */
export const lastSent = (ctx: QueryCtx, kitId: Id<"kits">) =>
	ctx.db
		.query("kit_reviews")
		.withIndex("by_kitId_and_submittedAt", (q) => q.eq("kitId", kitId))
		.order("desc")
		.first();

/** What was decided on a kit, the last first. */
export const decidedOn = (ctx: QueryCtx, kitId: Id<"kits">) =>
	ctx.db
		.query("kit_reviews")
		.withIndex("by_kitId_and_decidedAt", (q) =>
			q.eq("kitId", kitId).gt("decidedAt", 0)
		)
		.order("desc");

/** The kit's last review, decided or waiting: one taken back changed nothing. */
export async function latestReview(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<Doc<"kit_reviews"> | null> {
	return kit.pendingReviewId
		? await ctx.db.get("kit_reviews", kit.pendingReviewId)
		: await decidedOn(ctx, kit._id).first();
}

/**
 * Whether this kit was rejected, or one of the same maker's it was remixed from,
 * however far back: a copy of their own is no way round a rejection. Someone
 * else's remix is their own kit, and gets its own review.
 */
export async function turnedDown(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<boolean> {
	if ((await latestReview(ctx, kit))?.state === "rejected") {
		return true;
	}
	const from = kit.remixOfKitId
		? await ctx.db.get("kits", kit.remixOfKitId)
		: null;
	return from !== null && from.makerUserId === kit.makerUserId
		? await turnedDown(ctx, from)
		: false;
}

/** What its maker is told of a review: never who decided. */
export const reviewNewsValidator = v.object({
	note: v.optional(v.string()),
	reason: v.optional(reviewReasonValidator),
	/** `waiting`, `approved`, `changes_asked` or `rejected`; more may come. */
	state: v.string(),
});

export const reviewNews = ({ note, reason, state }: Doc<"kit_reviews">) => ({
	note,
	reason,
	state,
});

/**
 * Whether this version was decided with this credit: the same again would get
 * the same answer. Without a `credit`, whether it was decided at all, and then
 * `creditHelps` says whether another credit would do: only after changes asked.
 */
export async function alreadyReviewed(
	ctx: QueryCtx,
	{ kit, version }: { kit: Doc<"kits">; version: Doc<"kit_versions"> },
	credit?: Infer<typeof creditValidator>
): Promise<{ creditHelps: boolean } | null> {
	const last = await latestReview(ctx, kit);
	if (last?.versionId !== version._id) {
		return null;
	}
	const [was, now] = [last.credit, credit];
	const creditHelps = last.state === "changes_asked" && was?.kind === "person";
	const another =
		was?.kind === "person" &&
		now?.kind === "person" &&
		!(was.firstName === now.firstName && was.campus === now.campus);
	return creditHelps && another ? null : { creditHelps };
}

/**
 * Why this version can't go to review, its words and an earlier decision
 * (`alreadyReviewed`) aside; null when it can.
 */
export async function whyNotSubmit(
	ctx: QueryCtx,
	maker: AgeSubject,
	{ kit, version }: { kit: Doc<"kits">; version: Doc<"kit_versions"> },
	now: number
): Promise<SubmitRefusal | null> {
	const age = await adultRefusal(ctx, maker, "ask", now);
	if (age) {
		return age.code;
	}
	const profileId = maker.profile._id;
	if (await makerPaused(ctx, profileId)) {
		return "maker_paused";
	}
	if (await turnedDown(ctx, kit)) {
		return "rejected";
	}
	const waiting = await ctx.db
		.query("kit_reviews")
		.withIndex("by_makerUserId_and_state", (q) =>
			q.eq("makerUserId", profileId).eq("state", "waiting")
		)
		.first();
	if (waiting) {
		return "one_waiting";
	}
	return (await allThere(ctx, profileId, version.items))
		? null
		: "content_unavailable";
}

const target = {
	kitId: v.string(),
	/** The version they were shown: a later one is refused as `changed`. */
	versionId: v.string(),
};

const readResult = v.union(
	v.object({
		kit: v.object({
			forWhen: v.string(),
			items: v.array(kitItemValidator),
			kitId: v.id("kits"),
			name: v.string(),
			profileId: v.id("emotional_profiles"),
			versionId: v.id("kit_versions"),
		}),
		ok: v.literal(true),
	}),
	v.object({
		code: v.union(
			v.literal("closed"),
			v.literal("changed"),
			v.literal("too_many"),
			submitRefusalValidator
		),
		ok: v.literal(false),
	})
);

/** The version to check, once nothing but its words can refuse it. */
export const read = internalQuery({
	args: {
		...target,
		/** What they're sending it with; none while its words are looked over. */
		credit: v.optional(creditValidator),
		now: v.number(),
	},
	handler: async (ctx, args): Promise<Infer<typeof readResult>> => {
		const { profile, user } = await requireAuth(ctx);
		const found = await kitToSubmit(ctx, profile._id, args.kitId);
		if (!found) {
			return closed;
		}
		if (found.version._id !== args.versionId) {
			return refused("changed");
		}
		const why = await whyNotSubmit(ctx, { profile, user }, found, args.now);
		if (why) {
			return refused(why);
		}
		if (args.credit && (await alreadyReviewed(ctx, found, args.credit))) {
			return refused("already_reviewed");
		}
		// Before its words are read, which costs; `record` is what counts.
		if (
			args.credit &&
			!(await rateLimiter.check(ctx, "kitSubmit", { key: profile._id })).ok
		) {
			return refused("too_many");
		}
		const { _id, forWhen, items, name } = found.version;
		return {
			kit: {
				forWhen,
				items,
				kitId: found.kit._id,
				name,
				profileId: profile._id,
				versionId: _id,
			},
			ok: true,
		};
	},
	returns: readResult,
});

const recordResult = v.union(
	v.object({ ok: v.literal(true) }),
	v.object({
		code: v.union(
			v.literal("closed"),
			v.literal("changed"),
			v.literal("too_many"),
			submitRefusalValidator
		),
		ok: v.literal(false),
	})
);

/**
 * Sends the version for review: the row the reviewer opens and an approval
 * lists from. The kit keeps its own credit until then, so a link that's open
 * doesn't change. Agreeing to the shelf covers the maker's own pieces in it,
 * which an approval keeps (`../admin/kitDecision.ts`).
 */
export const record = internalMutation({
	args: { ...target, consentVersion: v.string(), credit: creditValidator },
	handler: async (ctx, args): Promise<Infer<typeof recordResult>> => {
		const { profile, user } = await requireAuth(ctx);
		const found = await kitToSubmit(ctx, profile._id, args.kitId);
		if (!found || (await beingErased(ctx, profile._id))) {
			return closed;
		}
		const { kit, version } = found;
		if (version._id !== args.versionId) {
			return refused("changed");
		}
		const now = Date.now();
		const why = await whyNotSubmit(ctx, { profile, user }, found, now);
		if (why) {
			return refused(why);
		}
		if (await alreadyReviewed(ctx, found, args.credit)) {
			return refused("already_reviewed");
		}
		const { ok } = await rateLimiter.limit(ctx, "kitSubmit", {
			key: profile._id,
		});
		if (!ok) {
			return refused("too_many");
		}
		const pendingReviewId = await ctx.db.insert("kit_reviews", {
			consentVersion: args.consentVersion,
			credit: args.credit,
			dueAt: now + KIT_REVIEW.dueMs,
			kitId: kit._id,
			makerType: kit.makerType,
			makerUserId: profile._id,
			state: "waiting",
			submittedAt: now,
			versionId: version._id,
		});
		await ctx.db.patch("kits", kit._id, {
			pendingReviewId,
			submittedAt: kit.submittedAt ?? now,
		});
		await captureKit(ctx, "kit_submitted", profile._id, {});
		return done;
	},
	returns: recordResult,
});
