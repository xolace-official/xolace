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
	fromShelf,
	upholdForItem,
	waitsWithoutIt,
} from "./delist";
import { itemTakenDown, sentLinkOf, withdrawLink } from "./links";
import { neverShared } from "./neverShared";
import { dropNumbersNotice, noteCopyTakenDown, noteStanding } from "./notices";
import { finishTakedown, purgeInstall, purgeItem } from "./purge";
import { callOffReview } from "./reviews";
import { pauseMaker } from "./standing";
import { dropItemStats, dropStats } from "./stats";
import { carriesTakenDown, takenKeysIn } from "./takenWords";
import { flagBanned } from "./watch";
import { leaveShelf } from "./withdraw";

/**
 * A takedown (#1248, #1190, #1193): for what's banned for everyone, child safety
 * or illegal content, a kit or one item of it goes from every copy, as an
 * uninstall takes it (`./purge.ts`). There's no way back. Its maker reads why and
 * their submissions are paused; whoever had a copy is told it's gone, here alone.
 * No copy of a kit taken down opens from the moment it is (`KEPT_FOR_COPIES`),
 * nor has an item that was (`itemTakenDown`), so the batches only clean up.
 *
 * It reaches the kits made from it first (`reach`): a remix that left its maker's
 * hands loses what it has of it as the kit did, and one only its maker ever had
 * stays theirs and goes to no one (`./takenWords.ts`).
 *
 * A kit's numbers go with it, and with an item how many felt worse after it
 * (`./stats.ts`, #1254).
 */

const COPIES = 25;
const REMIXES = 50;
/** Longer than a purge takes, so one still running is left alone. */
const PURGED_WITHIN_MS = 30 * 60 * 1000;
const RESUMED = 50;
const PURGES_RESUMED = 500;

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

/**
 * Kept on record, told to its maker, whose submissions stop, and purged from every
 * copy. A remix that only followed the kit it came from (`followed`) pauses no one:
 * its maker didn't bring those words to Xolace.
 */
async function announceAndPurge(
	ctx: MutationCtx,
	kit: Doc<"kits">,
	takedownId: Id<"kit_takedowns">,
	{ admin }: Why,
	kind: "item_taken_down" | "taken_down",
	followed = false
): Promise<void> {
	await noteStanding(ctx, kit, { kind, takedownId });
	if (kit.makerUserId && !followed) {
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
	const onShelf = await fromShelf(ctx, kit);
	const delisting = await endDelisting(ctx, kit, at);
	if (onShelf) {
		await flagBanned(ctx, kit._id, why.reason, delisting?.at ?? at);
	}
	await leaveShelf(ctx, kit, "taken_down");
	await withdrawLink(ctx, kit._id);
	await ctx.db.patch("kits", kit._id, { ...stands, makerTools: undefined });
	await dropStats(ctx, kit._id);
	await dropNumbersNotice(ctx, kit);
	const takedownId = await ctx.db.insert("kit_takedowns", {
		...why,
		at,
		kitId: kit._id,
		makerUserId: kit.makerUserId,
	});
	await announceAndPurge(ctx, kit, takedownId, why, "taken_down");
}

/**
 * One item: gone from every copy, also where its maker had dropped it since. The
 * kit is delisted until a version without it is approved, which may be one in
 * review already, unless the one others
 * get has none: then only the copies held it, and the kit stays where it is, a
 * report of it too. Says whether it had it. `ofTakedownId` when the kit is a
 * remix and the item went from a kit it was made from: that takedown's walk
 * reaches what was made from this one too, so this one starts none, and the
 * delisting counts against no one (`followed`).
 */
export async function takeDownItem(
	ctx: MutationCtx,
	before: Doc<"kits">,
	itemKey: string,
	why: Why,
	ofTakedownId?: Id<"kit_takedowns">
): Promise<boolean> {
	const at = Date.now();
	const takedownId = await ctx.db.insert("kit_takedowns", {
		...why,
		at,
		itemKey,
		kitId: before._id,
		makerUserId: before.makerUserId,
		...(ofTakedownId ? { ofTakedownId, remixesReachedAt: at } : {}),
	});
	const itemsTakenDown = [...(before.itemsTakenDown ?? []), itemKey];
	await ctx.db.patch("kits", before._id, { itemsTakenDown });
	await dropItemStats(ctx, before._id, itemKey);
	const kit: Doc<"kits"> = { ...before, itemsTakenDown };

	const { liveVersionId } = await asOthersHad(ctx, kit);
	const live =
		liveVersionId && (await ctx.db.get("kit_versions", liveVersionId));
	const inLive = live
		? live.items.some((item) => item.itemKey === itemKey)
		: false;
	const delisting = await delistingOf(ctx, kit);
	if (inLive && !delisting) {
		await delistKit(ctx, kit, {
			...why,
			takedownId,
			...(ofTakedownId ? { followed: true as const } : {}),
		});
	} else {
		if (kit.pendingReviewId && !(await waitsWithoutIt(ctx, kit))) {
			await ctx.db.patch("kit_reviews", kit.pendingReviewId, {
				calledOff: true,
			});
			await callOffReview(ctx, kit);
		}
		if (inLive && delisting) {
			await upholdForItem(ctx, kit, delisting, { ...why, takedownId });
		}
	}
	await announceAndPurge(
		ctx,
		kit,
		takedownId,
		why,
		"item_taken_down",
		ofTakedownId !== undefined
	);
	return inLive;
}

/**
 * Whether what others get of a kit has anything that was taken down, of it or of
 * one it was made from. By link that's the version its maker last sent, not what
 * they saved since (`asOthersHad`).
 */
export async function othersGetTakenDown(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<boolean> {
	const { liveVersionId } = await asOthersHad(ctx, kit);
	const had =
		liveVersionId && (await ctx.db.get("kit_versions", liveVersionId));
	return had ? await carriesTakenDown(ctx, kit, had) : false;
}

/**
 * A kit made from one that had a takedown, and out of its maker's hands: each
 * item it has of what was taken down, reworded or not, goes from it as from the
 * kit it came from. With the name or the "for when…" line of a kit taken down
 * whole and nothing else of it, it's delisted until those are out. Its maker
 * reads why, never the team's note, which was to someone else. Says whether an
 * item went from it.
 */
async function takeFromRemix(
	ctx: MutationCtx,
	remixId: Id<"kits">,
	{ _id: takedownId, admin, reason }: Doc<"kit_takedowns">
): Promise<boolean> {
	const current = () => ctx.db.get("kits", remixId);
	const remix = await current();
	if (!remix || neverShared(remix) || remix.shelf === "taken_down") {
		return false;
	}
	let took = false;
	for (const itemKey of await takenKeysIn(ctx, remix)) {
		const kit = await current();
		if (kit && !itemTakenDown(kit, itemKey)) {
			await takeDownItem(ctx, kit, itemKey, { admin, reason }, takedownId);
			took = true;
		}
	}
	const left = await current();
	const others =
		left?.shelf === "listed" ||
		(left?.shelf === "none" && (await sentLinkOf(ctx, left._id)) !== null);
	if (left && others && (await othersGetTakenDown(ctx, left))) {
		await delistKit(ctx, left, { admin, followed: true, reason });
	}
	return took;
}

/**
 * One batch of the kits made from another, of everyone's: those that go back to
 * the kit of this takedown, however far, lose what they have of it
 * (`takeFromRemix`). `ancestorKitIds` can't be looked up by one of its ids, so
 * every remix is passed over; with the newest id first they come before
 * the kits made from nothing, where it stops. A remix that loses an item may
 * have given it a key of its own, which one made from it has and may have been
 * passed with already: they're passed over again until a pass takes nothing
 * (`remixesAgain`), each pass taking at least one item more. Then the kit's own
 * copies go (`purge`). A batch run twice finds nothing left to do.
 */
export const reach = internalMutation({
	args: { takedownId: v.id("kit_takedowns") },
	handler: async (ctx, { takedownId }) => {
		const takedown = await ctx.db.get("kit_takedowns", takedownId);
		if (!takedown || takedown.remixesReachedAt !== undefined) {
			return null;
		}
		const { kitId } = takedown;
		const remixes = await ctx.db
			.query("kits")
			.withIndex("by_remixOfKitId_and_shelf")
			.order("desc")
			.paginate({ cursor: takedown.remixesCursor ?? null, numItems: REMIXES });
		let { isDone } = remixes;
		let again = takedown.remixesAgain === true;
		for (const remix of remixes.page) {
			if (remix.remixOfKitId === undefined) {
				isDone = true;
				break;
			}
			if (
				(remix.remixOfKitId === kitId ||
					remix.ancestorKitIds?.includes(kitId)) &&
				(await takeFromRemix(ctx, remix._id, takedown))
			) {
				again = true;
			}
		}
		const reached = isDone && !again;
		await ctx.db.patch("kit_takedowns", takedownId, {
			remixesAgain: again && !isDone ? true : undefined,
			remixesCursor: isDone ? undefined : remixes.continueCursor,
			...(reached ? { remixesReachedAt: Date.now() } : {}),
		});
		await ctx.scheduler.runAfter(
			0,
			reached ? internal.kits.takedown.purge : internal.kits.takedown.reach,
			{ takedownId }
		);
		return null;
	},
	returns: v.null(),
});

/**
 * One batch of copies: each loses the kit, or the item, and whose it was is told.
 * Not before the kits made from it were looked at (`reach`), which goes first.
 * Its tools go in batches of their own (`./purge.ts`), the last of which finishes
 * the takedown.
 * How far it got is kept with the takedown, so it can go on after a stop
 * (`resume`), and a batch run twice finds nothing left to do.
 */
export const purge = internalMutation({
	args: { takedownId: v.id("kit_takedowns") },
	handler: async (ctx, { takedownId }) => {
		const takedown = await ctx.db.get("kit_takedowns", takedownId);
		const kit = takedown && (await ctx.db.get("kits", takedown.kitId));
		if (!(takedown && kit) || takedown.copiesGoneAt !== undefined) {
			return null;
		}
		if (takedown.remixesReachedAt === undefined) {
			await ctx.scheduler.runAfter(0, internal.kits.takedown.reach, {
				takedownId,
			});
			return null;
		}
		const { cursor, itemKey } = takedown;
		const copies = await ctx.db
			.query("kit_installs")
			.withIndex("by_kitId", (q) => q.eq("kitId", kit._id))
			.paginate({ cursor: cursor ?? null, numItems: COPIES });
		for (const install of copies.page) {
			if (itemKey === undefined) {
				await purgeInstall(ctx, install, { takedownId });
				await noteCopyTakenDown(ctx, kit, install, "copy_taken_down");
				continue;
			}
			const entry = install.items.find((i) => i.itemKey === itemKey);
			if (entry && !entry.removed) {
				await purgeItem(ctx, install, entry, takedownId);
				await noteCopyTakenDown(ctx, kit, install, "copy_item_taken_down");
			}
		}
		if (copies.isDone) {
			await ctx.db.patch("kit_takedowns", takedownId, {
				copiesGoneAt: Date.now(),
				cursor: undefined,
			});
			await finishTakedown(ctx, takedownId);
			return null;
		}
		await ctx.db.patch("kit_takedowns", takedownId, {
			cursor: copies.continueCursor,
		});
		await ctx.scheduler.runAfter(0, internal.kits.takedown.purge, {
			takedownId,
		});
		return null;
	},
	returns: v.null(),
});

/**
 * Goes on with everything that should have finished by now and hasn't, since a
 * batch that failed schedules no next one: takedowns with remixes or copies still
 * to go through, and purges of a copy's tools. Those of an uninstall count too, as what
 * was taken down may be in a copy its holder had removed already.
 */
export const resume = internalMutation({
	args: {},
	handler: async (ctx) => {
		const startedBy = Date.now() - PURGED_WITHIN_MS;
		const stopped = await ctx.db
			.query("kit_takedowns")
			.withIndex("by_copiesGoneAt_and_at", (q) =>
				q.eq("copiesGoneAt", undefined).lt("at", startedBy)
			)
			.take(RESUMED);
		for (const { _id: takedownId } of stopped) {
			await ctx.scheduler.runAfter(0, internal.kits.takedown.purge, {
				takedownId,
			});
		}
		const purges = await ctx.db
			.query("kit_purges")
			.withIndex("by_creation_time", (q) => q.lt("_creationTime", startedBy))
			.take(PURGES_RESUMED);
		for (const { _id: purgeId } of purges) {
			await ctx.scheduler.runAfter(0, internal.kits.purge.step, { purgeId });
		}
		return null;
	},
	returns: v.null(),
});
