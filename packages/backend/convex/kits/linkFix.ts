import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
	action,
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
import { allThere } from "./make";
import {
	agreedToShare,
	heldBackValidator,
	madeKit,
	madeKitValidator,
	whatHoldsBack,
} from "./share";
import {
	kitToSubmit,
	linkFixOnly,
	linkFixToSend,
	oneWaiting,
} from "./submission";

/**
 * Sending the fix of a delisted kit whose maker can't put it on the shelf
 * (`linkFixOnly`, #1247): a review for its link alone. It asks what sharing by
 * link asks (`./share.ts`), not the shelf's consents, and an approval opens the
 * link again on this version (`../admin/kitDecision.ts` `reopenLink`).
 */

const refusal = v.object({
	/**
	 * `closed`: kits are off, it isn't theirs, or there's nothing of it to send for
	 * its link. `one_waiting`: a kit of theirs is in review already.
	 * `content_unavailable`: something an item opens is gone. `too_many`: past what
	 * they may send in a day.
	 */
	code: v.union(
		v.literal("closed"),
		v.literal("content_unavailable"),
		v.literal("one_waiting"),
		v.literal("too_many")
	),
	ok: v.literal(false),
});

/** The version they'd send now, or why they can't. */
async function toFix(
	ctx: QueryCtx,
	maker: AgeSubject,
	kitId: string,
	now: number
): Promise<
	{ kit: Doc<"kits">; version: Doc<"kit_versions"> } | Infer<typeof refusal>
> {
	const { _id: profileId } = maker.profile;
	const found = await kitToSubmit(ctx, profileId, kitId);
	if (
		!(
			found &&
			(await linkFixOnly(ctx, maker, found.kit, now)) &&
			(await linkFixToSend(ctx, found))
		)
	) {
		return closed;
	}
	if (await oneWaiting(ctx, profileId)) {
		return refused("one_waiting");
	}
	return (await allThere(ctx, profileId, found.version.items))
		? found
		: refused("content_unavailable");
}

const readResult = v.union(
	v.object({ made: madeKitValidator, ok: v.literal(true) }),
	refusal
);

/** The version to check, once nothing but its words can refuse it. */
export const read = internalQuery({
	args: { kitId: v.string(), now: v.number() },
	handler: async (ctx, args): Promise<Infer<typeof readResult>> => {
		const { profile, user } = await requireAuth(ctx);
		const found = await toFix(ctx, { profile, user }, args.kitId, args.now);
		if ("code" in found) {
			return found;
		}
		// Before its words are read, which costs; `record` is what counts.
		const { ok } = await rateLimiter.check(ctx, "kitSubmit", {
			key: profile._id,
		});
		return ok
			? {
					made: await madeKit(ctx, found.kit, found.version, profile._id),
					ok: true,
				}
			: refused("too_many");
	},
	returns: readResult,
});

const said = {
	/** They were told how much of its wording only they understand. */
	acknowledged: v.optional(v.boolean()),
	/** A piece of theirs that's new in it may go along. */
	agreedPiece: v.optional(v.boolean()),
	firstName: v.optional(v.string()),
};

const sendResult = v.union(
	v.object({ ok: v.literal(true) }),
	refusal,
	heldBackValidator
);

/** Puts the fix in the Queue; everything is asked again, in case it changed meanwhile. */
export const record = internalMutation({
	args: {
		agreedPiece: said.agreedPiece,
		firstName: said.firstName,
		kitId: v.id("kits"),
		versionId: v.id("kit_versions"),
	},
	handler: async (ctx, args): Promise<Infer<typeof sendResult>> => {
		const { profile, user } = await requireAuth(ctx);
		const now = Date.now();
		const found = await toFix(ctx, { profile, user }, args.kitId, now);
		if ("code" in found) {
			return found;
		}
		if (await beingErased(ctx, profile._id)) {
			return closed;
		}
		const { kit, version } = found;
		const agreed = await agreedToShare(ctx, kit, profile._id, args);
		if (!agreed) {
			return refused("unavailable");
		}
		const { ok } = await rateLimiter.limit(ctx, "kitSubmit", {
			key: profile._id,
		});
		if (!ok) {
			return refused("too_many");
		}
		const pendingReviewId = await ctx.db.insert("kit_reviews", {
			credit: agreed.credit,
			dueAt: now + KIT_REVIEW.dueMs,
			kind: "link_fix",
			kitId: kit._id,
			makerType: kit.makerType,
			makerUserId: profile._id,
			state: "waiting",
			submittedAt: now,
			versionId: version._id,
		});
		await ctx.db.patch("kits", kit._id, { pendingReviewId });
		return done;
	},
	returns: sendResult,
});

/**
 * Send it. `ask` says what they're still to give or hear first, as for a link
 * (`share.link`); its words are checked as a link's are.
 */
export const send = action({
	args: { ...said, kitId: v.string() },
	handler: async (ctx, args): Promise<Infer<typeof sendResult>> => {
		const found = await ctx.runQuery(internal.kits.linkFix.read, {
			kitId: args.kitId,
			now: Date.now(),
		});
		if (!found.ok) {
			return found;
		}
		const { kitId, versionId } = found.made;
		const { acknowledged, agreedPiece } = args;
		const firstName = args.firstName?.trim();
		return (
			(await whatHoldsBack(ctx, found.made, {
				acknowledged,
				agreedPiece,
				firstName,
			})) ??
			(await ctx.runMutation(internal.kits.linkFix.record, {
				agreedPiece,
				firstName,
				kitId,
				versionId,
			}))
		);
	},
	returns: sendResult,
});
