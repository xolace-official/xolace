import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import {
	asOthersHad,
	delistingOf,
	delistKit,
	endDelisting,
	relistKit,
	upholdDelisting,
} from "./delist";
import { holdsTakenDown, withdrawLink } from "./links";
import { noteRemoved, noteStanding } from "./notices";
import { purgeInstall, purgeItem } from "./purge";
import { callOffReview } from "./reviews";
import { pauseMaker } from "./standing";
import { leaveShelf } from "./withdraw";

/**
 * A takedown (#1248, #1190, #1193): for what's banned for everyone, child safety
 * or illegal content, a kit or one item of it goes from every copy, as an
 * uninstall takes it (`./purge.ts`). There's no way back. Its maker reads why and
 * their submissions are paused; whoever had a copy is told it's gone, here alone.
 * No copy of a kit taken down opens from the moment it is (`KEPT_FOR_COPIES`),
 * nor has an item that was (`itemTakenDown`), so the batches only clean up.
 *
 * A kit's numbers go with it: "answered" and "helped" are counted on the copies.
 * The table that sums them (#1254) deletes the kit's rows in `takeDownKit`.
 */

const COPIES = 25;

/** The takedown of a whole kit, if there was one. */
export const takedownOf = (ctx: QueryCtx, kitId: Id<"kits">) =>
	ctx.db
		.query("kit_takedowns")
		.withIndex("by_kitId_and_itemKey", (q) =>
			q.eq("kitId", kitId).eq("itemKey", undefined)
		)
		.unique();

/** The admin, and what its maker reads. */
type Why = Pick<Doc<"kit_takedowns">, "admin" | "note" | "reason">;

/** Kept on record, told to its maker, whose submissions stop, and purged from every copy. */
async function takeDown(
	ctx: MutationCtx,
	kit: Doc<"kits">,
	takedownId: Id<"kit_takedowns">,
	{ admin }: Why,
	kind: "item_taken_down" | "taken_down"
): Promise<void> {
	await noteStanding(ctx, kit, { kind, takedownId });
	if (kit.makerUserId) {
		await pauseMaker(ctx, kit.makerUserId, kit, { pausedBy: admin });
	}
	await ctx.scheduler.runAfter(0, internal.kits.takedown.purge, {
		takedownId,
	});
}

/** The whole kit: off the shelf, its link closed for good and every copy gone. */
export async function takeDownKit(
	ctx: MutationCtx,
	kit: Doc<"kits">,
	why: Why
): Promise<void> {
	const at = Date.now();
	const stands = await asOthersHad(ctx, kit);
	await endDelisting(ctx, kit, at);
	await leaveShelf(ctx, kit, "taken_down");
	await withdrawLink(ctx, kit._id);
	await ctx.db.patch("kits", kit._id, { ...stands, makerTools: undefined });
	const takedownId = await ctx.db.insert("kit_takedowns", {
		...why,
		at,
		kitId: kit._id,
		makerUserId: kit.makerUserId,
	});
	await takeDown(ctx, kit, takedownId, why, "taken_down");
}

/** The kit, its review called off if what waits still has the item: one without it can still be what puts the kit back. */
async function withoutBadReview(
	ctx: MutationCtx,
	kit: Doc<"kits">
): Promise<Doc<"kits">> {
	const { pendingReviewId } = kit;
	const review =
		pendingReviewId && (await ctx.db.get("kit_reviews", pendingReviewId));
	const sent = review && (await ctx.db.get("kit_versions", review.versionId));
	if (!(sent && holdsTakenDown(kit, sent))) {
		return kit;
	}
	await callOffReview(ctx, kit);
	return { ...kit, pendingReviewId: undefined };
}

/**
 * One item: gone from every copy, also where its maker had dropped it since. The
 * kit is delisted until a version without it is approved, unless the one others
 * get has none: then only the copies held it, and a kit just a report had
 * delisted goes back.
 */
export async function takeDownItem(
	ctx: MutationCtx,
	before: Doc<"kits">,
	itemKey: string,
	why: Why
): Promise<void> {
	const takedownId = await ctx.db.insert("kit_takedowns", {
		...why,
		at: Date.now(),
		itemKey,
		kitId: before._id,
		makerUserId: before.makerUserId,
	});
	const itemsTakenDown = [...(before.itemsTakenDown ?? []), itemKey];
	await ctx.db.patch("kits", before._id, { itemsTakenDown });
	let kit: Doc<"kits"> = { ...before, itemsTakenDown };

	const { liveVersionId } = await asOthersHad(ctx, kit);
	const live =
		liveVersionId && (await ctx.db.get("kit_versions", liveVersionId));
	const inLive = live ? holdsTakenDown(kit, live) : false;
	const delisting = await delistingOf(ctx, kit);
	if (inLive && !delisting) {
		await delistKit(ctx, kit, { ...why, takedownId });
	} else {
		kit = await withoutBadReview(ctx, kit);
		if (inLive && delisting) {
			await upholdDelisting(ctx, kit, delisting, { ...why, takedownId });
		} else if (delisting && !delisting.admin) {
			await relistKit(ctx, kit);
		}
	}
	await takeDown(ctx, kit, takedownId, why, "item_taken_down");
}

/** One batch of copies: each loses the kit, or the item, and whose it was is told. */
export const purge = internalMutation({
	args: {
		cursor: v.optional(v.string()),
		takedownId: v.id("kit_takedowns"),
	},
	handler: async (ctx, { cursor, takedownId }) => {
		const takedown = await ctx.db.get("kit_takedowns", takedownId);
		const kit = takedown && (await ctx.db.get("kits", takedown.kitId));
		if (!(takedown && kit)) {
			return null;
		}
		const { itemKey } = takedown;
		const copies = await ctx.db
			.query("kit_installs")
			.withIndex("by_kitId", (q) => q.eq("kitId", kit._id))
			.paginate({ cursor: cursor ?? null, numItems: COPIES });
		for (const install of copies.page) {
			if (itemKey === undefined) {
				await purgeInstall(ctx, install);
				await noteRemoved(ctx, kit, install, "kit_removed");
				continue;
			}
			const entry = install.items.find((i) => i.itemKey === itemKey);
			if (entry && !entry.removed) {
				await purgeItem(ctx, install, entry);
				await noteRemoved(ctx, kit, install, "kit_item_removed");
			}
		}
		if (!copies.isDone) {
			await ctx.scheduler.runAfter(0, internal.kits.takedown.purge, {
				cursor: copies.continueCursor,
				takedownId,
			});
		}
		return null;
	},
	returns: v.null(),
});
