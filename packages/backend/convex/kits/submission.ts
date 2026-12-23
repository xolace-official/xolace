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
import { delistingOf } from "./delist";
import { closed, done, refused } from "./installItems";
import { sentLinkOf } from "./links";
import { allThere } from "./make";
import { keepsLive, ownKit } from "./read";
import {
	decidedOnFix,
	fixRejected,
	kindSent,
	latestReview,
	sentByMaker,
	turnedDown,
} from "./reviews";
import { makerPaused } from "./standing";
import { kitsEnabled } from "./switch";
import { carriesTakenDown } from "./takenWords";
import { creditValidator, kitItemValidator } from "./validators";

/**
 * Whether a kit may go to review, and the row that says it did (#1244). Asked
 * once before its words are checked and again as it's written, since anything
 * may have changed while the check ran.
 */

/**
 * `age_required`: they haven't said when they were born. `age_restricted`:
 * under 18. `maker_paused`: an admin paused their submissions. `one_waiting`:
 * a kit of theirs is in review already. `already_reviewed`: this very version
 * was decided, is the one on the shelf or was delisted, and it or its credit needs a change
 * first. `rejected`: this kit, or one of theirs it was remixed from, was turned
 * down before it was ever listed, for good but for an appeal. `content_unavailable`: something an item opens is gone.
 * `item_taken_down`: this version still has an item that was taken down (#1248).
 */
export const submitRefusalValidator = v.union(
	v.literal("age_required"),
	v.literal("age_restricted"),
	v.literal("maker_paused"),
	v.literal("rejected"),
	v.literal("one_waiting"),
	v.literal("already_reviewed"),
	v.literal("content_unavailable"),
	v.literal("item_taken_down")
);
export type SubmitRefusal = Infer<typeof submitRefusalValidator>;

/** Their kit, in the version they'd send now; null when it isn't theirs to submit. */
export async function kitToSubmit(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	kitId: string
): Promise<{ kit: Doc<"kits">; version: Doc<"kit_versions"> } | null> {
	const id = kitsEnabled() ? ctx.db.normalizeId("kits", kitId) : null;
	return await ownKit(ctx, id ? await ctx.db.get("kits", id) : null, profileId);
}

/** Whether its maker withdrew it, also once they share it by link since (#1246). */
const leftByMaker = async (ctx: QueryCtx, kit: Doc<"kits">): Promise<boolean> =>
	kit.shelf === "none" &&
	(kit.withdrawnAt !== undefined || (await sentLinkOf(ctx, kit._id)) !== null);

/**
 * Whether this version was decided with this credit: the same again would get
 * the same answer, but for one that was approved and that its maker has withdrawn.
 * Without a `credit`, whether it was decided at all, and then
 * `creditHelps` says whether another credit would do: only after changes asked.
 */
export async function alreadyReviewed(
	ctx: QueryCtx,
	{ kit, version }: { kit: Doc<"kits">; version: Doc<"kit_versions"> },
	credit?: Infer<typeof creditValidator>
): Promise<{ creditHelps: boolean } | null> {
	if (keepsLive(kit) && version._id === kit.liveVersionId) {
		return { creditHelps: false };
	}
	const last = await latestReview(ctx, kit);
	if (last?.versionId !== version._id) {
		return null;
	}
	if (last.state === "approved" && (await leftByMaker(ctx, kit))) {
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

/** Why this maker can't have a kit reviewed now, whichever kit; null when they can. */
export async function makerRefusal(
	ctx: QueryCtx,
	maker: AgeSubject,
	now: number
): Promise<"age_required" | "age_restricted" | "maker_paused" | null> {
	const age = await adultRefusal(ctx, maker, "ask", now);
	if (age) {
		return age.code;
	}
	return (await makerPaused(ctx, maker.profile._id)) ? "maker_paused" : null;
}

/** Whether something they sent waits: a review the server opened doesn't count. */
export async function oneWaiting(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	for await (const review of ctx.db
		.query("kit_reviews")
		.withIndex("by_makerUserId_and_state", (q) =>
			q.eq("makerUserId", profileId).eq("state", "waiting")
		)) {
		if (sentByMaker(review)) {
			return true;
		}
	}
	return false;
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
	const refusal = await makerRefusal(ctx, maker, now);
	if (refusal) {
		return refusal;
	}
	const profileId = maker.profile._id;
	if (await turnedDown(ctx, kit)) {
		return "rejected";
	}
	if (await oneWaiting(ctx, profileId)) {
		return "one_waiting";
	}
	if (await carriesTakenDown(ctx, kit, version)) {
		return "item_taken_down";
	}
	return (await allThere(ctx, profileId, version.items))
		? null
		: "content_unavailable";
}

/**
 * Whether a review of this delisted kit is about its link alone (`link_fix`,
 * #1247): it was only shared by link, which asks no one's age, and its maker can't
 * put it on the shelf, for who they are, a pause, or a rejection before.
 */
export async function linkFixOnly(
	ctx: QueryCtx,
	maker: AgeSubject,
	kit: Doc<"kits">,
	now: number
): Promise<boolean> {
	const delisting = await delistingOf(ctx, kit);
	return (
		delisting?.from === "none" &&
		((await makerRefusal(ctx, maker, now)) !== null ||
			(await turnedDown(ctx, kit)))
	);
}

/** Whether they have a fix of it to send for that: a version nobody has decided on, without what was taken down. */
export async function linkFixToSend(
	ctx: QueryCtx,
	{ kit, version }: { kit: Doc<"kits">; version: Doc<"kit_versions"> }
): Promise<boolean> {
	return (
		!kit.pendingReviewId &&
		version._id !== kit.liveVersionId &&
		!(await carriesTakenDown(ctx, kit, version)) &&
		!(await fixRejected(ctx, kit)) &&
		(await decidedOnFix(ctx, kit))?.versionId !== version._id
	);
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
 * lists from. A kit on the shelf stays there as it is meanwhile, and this is an
 * `update` of it (#1245); on a delisted one it's the `fix` that would put it back
 * (#1247). The kit keeps its own credit until then, so a link
 * that's open doesn't change. Agreeing to the shelf covers the maker's own pieces in it,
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
			...kindSent(kit),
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
