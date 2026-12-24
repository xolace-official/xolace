import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { checkContent } from "./goneContent";
import { holdsTakenDown, openLinkOf } from "./links";
import { noteStanding } from "./notices";
import { callOffReview, lastSent } from "./reviews";
import { liftForDismissed, pauseForDelistings } from "./standing";
import { flagBanned } from "./watch";
import { leaveShelf } from "./withdraw";

/**
 * A delisting and the way back (#1247, #1193): the kit is off the shelf and its
 * link opens nothing until it's relisted, or a changed version of it is approved
 * (a `fix` review, or a `link_fix` for its link alone). The link's row stays open and so do the copies people have.
 * On the shelf or off it, while it's delisted `liveVersionId` is the version
 * others had and `pendingVersionId` what its maker saved since.
 */

/** The team's words to the maker, once an admin has looked. */
type Why = Pick<
	Doc<"kit_delistings">,
	"admin" | "followed" | "note" | "reason" | "takedownId"
>;

export const delistingOf = async (
	ctx: QueryCtx,
	{ delistingId }: Pick<Doc<"kits">, "delistingId">
): Promise<Doc<"kit_delistings"> | null> =>
	delistingId ? await ctx.db.get("kit_delistings", delistingId) : null;

/** On the shelf, or only off it for as long as it's delisted. */
export const fromShelf = async (
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<boolean> =>
	kit.shelf === "listed" || (await delistingOf(ctx, kit))?.from === "listed";

const versionsOf = (ctx: QueryCtx, kitId: Id<"kits">) =>
	ctx.db
		.query("kit_versions")
		.withIndex("by_kit_and_number", (q) => q.eq("kitId", kitId))
		.order("desc");

/** The version of a kit off the shelf that others had: what its link opened, else the last sent. */
async function versionOthersHad(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<Id<"kit_versions"> | undefined> {
	const link = await openLinkOf(ctx, kit._id);
	if (link?.sentVersionId) {
		return link.sentVersionId;
	}
	for await (const version of versionsOf(ctx, kit._id)) {
		if (version.sentAt !== undefined) {
			return version._id;
		}
	}
	return kit.liveVersionId;
}

/**
 * The versions a kit off the shelf stands with once it's delisted or taken down:
 * the one others had as its live one, and what its maker saved since behind it.
 */
export async function asOthersHad(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<
	Pick<Doc<"kits">, "coverKey" | "liveVersionId" | "pendingVersionId">
> {
	const { coverKey, liveVersionId, pendingVersionId } = kit;
	const othersId =
		kit.shelf === "none" ? await versionOthersHad(ctx, kit) : liveVersionId;
	const others = othersId && (await ctx.db.get("kit_versions", othersId));
	return others && othersId !== liveVersionId
		? {
				coverKey: others.coverKey,
				liveVersionId: othersId,
				pendingVersionId: liveVersionId,
			}
		: { coverKey, liveVersionId, pendingVersionId };
}

/** Marks what it said until now, so no copy of it reaches the model (`keptFromAi`). */
async function markVersions(
	ctx: MutationCtx,
	kitId: Id<"kits">,
	liveVersionId: Id<"kit_versions"> | undefined,
	at: number
): Promise<void> {
	const live =
		liveVersionId && (await ctx.db.get("kit_versions", liveVersionId));
	if (!live) {
		return;
	}
	for await (const version of versionsOf(ctx, kitId)) {
		if (version.number <= live.number && version.delistedAt === undefined) {
			await ctx.db.patch("kit_versions", version._id, { delistedAt: at });
		}
	}
}

/** Whether what waits in the Queue has nothing that was taken down in it (#1248). */
export async function waitsWithoutIt(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<boolean> {
	const { pendingReviewId } = kit;
	const review =
		pendingReviewId && (await ctx.db.get("kit_reviews", pendingReviewId));
	const sent = review && (await ctx.db.get("kit_versions", review.versionId));
	return sent ? !holdsTakenDown(kit, sent) : false;
}

/**
 * Delists a kit that's on the shelf or shared by link, and tells its maker. With
 * no `why` a report did it, before anyone looked. One behind an item takedown is
 * told of there (`./takedown.ts`), and a version in review without the item goes on
 * waiting, now as the fix.
 */
export async function delistKit(
	ctx: MutationCtx,
	kit: Doc<"kits">,
	why: Why = {}
): Promise<void> {
	const from = kit.shelf;
	if (from !== "listed" && from !== "none") {
		return;
	}
	const at = Date.now();
	const stands = await asOthersHad(ctx, kit);
	const fixId =
		why.takedownId && (await waitsWithoutIt(ctx, kit))
			? kit.pendingReviewId
			: undefined;
	const calledOffReviewId = fixId ? undefined : kit.pendingReviewId;
	const delistingId = await ctx.db.insert("kit_delistings", {
		...why,
		at,
		calledOffReviewId,
		from,
		kitId: kit._id,
		makerUserId: kit.makerUserId,
		shelfRank: kit.shelfRank,
	});
	if (calledOffReviewId) {
		await ctx.db.patch("kit_reviews", calledOffReviewId, { calledOff: true });
	}
	if (fixId) {
		await ctx.db.patch("kit_reviews", fixId, { kind: "fix" });
	}
	await leaveShelf(
		ctx,
		{ ...kit, pendingReviewId: calledOffReviewId },
		"delisted"
	);
	await ctx.db.patch("kits", kit._id, { ...stands, delistingId });
	await markVersions(ctx, kit._id, stands.liveVersionId, at);
	if (from === "listed") {
		await flagBanned(ctx, kit._id, why.reason, at);
	}
	if (!why.takedownId) {
		await noteStanding(ctx, kit, {
			delistingId,
			kind: why.admin ? "delisted" : "delisted_by_report",
		});
	}
	// Following a kit theirs was made from says nothing of them.
	if (kit.makerUserId && !why.followed) {
		await pauseForDelistings(ctx, kit.makerUserId, kit);
	}
}

/** An admin looked at a kit a report had delisted, and it stays so: now with why. */
export async function upholdDelisting(
	ctx: MutationCtx,
	kit: Doc<"kits">,
	delisting: Doc<"kit_delistings">,
	why: Why
): Promise<void> {
	await ctx.db.patch("kit_delistings", delisting._id, why);
	if (delisting.from === "listed") {
		await flagBanned(ctx, kit._id, why.reason, delisting.at);
	}
	if (!why.takedownId) {
		await noteStanding(ctx, kit, {
			delistingId: delisting._id,
			kind: "delisted",
		});
	}
}

/**
 * What waited in the Queue when the kit was delisted waits again, as it did and
 * due when it was: its maker did nothing to lose it. Not once they saved another
 * version meanwhile, or sent anything since for this kit, nor with an item that
 * was taken down in it. Another kit of theirs
 * may wait by now: two then do, rather than one lost without a word.
 */
async function waitAgain(
	ctx: MutationCtx,
	kit: Doc<"kits">,
	{ at, calledOffReviewId }: Doc<"kit_delistings">,
	as: Pick<Doc<"kit_reviews">, "kind"> = {}
): Promise<void> {
	const review =
		calledOffReviewId && (await ctx.db.get("kit_reviews", calledOffReviewId));
	const newest = await versionsOf(ctx, kit._id).first();
	const sent = review && (await ctx.db.get("kit_versions", review.versionId));
	if (
		!(review && sent) ||
		holdsTakenDown(kit, sent) ||
		(newest && newest.createdAt > at) ||
		(await lastSent(ctx, kit._id))?._id !== review._id
	) {
		return;
	}
	await ctx.db.patch("kit_reviews", review._id, {
		...as,
		calledOff: undefined,
		state: "waiting",
	});
	await ctx.db.patch("kits", kit._id, { pendingReviewId: review._id });
}

/**
 * An item was taken down of a kit that was delisted already, and the version
 * others had has it. What was called off then waits again as the fix when it has
 * none of it, as it goes on waiting had the takedown come first (`delistKit`).
 */
export async function upholdForItem(
	ctx: MutationCtx,
	kit: Doc<"kits">,
	delisting: Doc<"kit_delistings">,
	why: Why
): Promise<void> {
	await upholdDelisting(ctx, kit, delisting, why);
	await waitAgain(ctx, kit, delisting, { kind: "fix" });
	await ctx.db.patch("kit_delistings", delisting._id, {
		calledOffReviewId: undefined,
	});
}

/** The delisting is over: what the kit goes back with. */
export async function endDelisting(
	ctx: MutationCtx,
	kit: Doc<"kits">,
	now: number
): Promise<Doc<"kit_delistings"> | null> {
	const delisting = await delistingOf(ctx, kit);
	if (delisting) {
		await ctx.db.patch("kit_delistings", delisting._id, { endedAt: now });
		await ctx.db.patch("kits", kit._id, { delistingId: undefined });
	}
	return delisting;
}

/**
 * Puts a delisted kit back where it was, in the version it had: on the shelf in
 * its place, or behind its link, with what was in review then (`waitAgain`). What
 * its maker changed meanwhile waits to be sent, as it would have. `dismissed` when nothing was wrong with it: then it
 * doesn't count against them.
 */
export async function relistKit(
	ctx: MutationCtx,
	kit: Doc<"kits">,
	{ dismissed = false }: { dismissed?: boolean } = {}
): Promise<void> {
	const now = Date.now();
	const delisting = await endDelisting(ctx, kit, now);
	if (!delisting) {
		return;
	}
	const onShelf = delisting.from === "listed";
	const saved =
		kit.pendingVersionId &&
		(await ctx.db.get("kit_versions", kit.pendingVersionId));
	await ctx.db.patch(
		"kits",
		kit._id,
		onShelf
			? { shelf: "listed", shelfRank: delisting.shelfRank }
			: {
					// Off the shelf the live version is the one last saved.
					...(saved
						? { coverKey: saved.coverKey, liveVersionId: saved._id }
						: {}),
					pendingVersionId: undefined,
					shelf: "none",
				}
	);
	const waiting =
		kit.pendingReviewId &&
		(await ctx.db.get("kit_reviews", kit.pendingReviewId));
	if (waiting?.kind === "link_fix") {
		// Its link is open again: they send what they changed on it themselves.
		await callOffReview(ctx, kit);
	} else if (kit.pendingReviewId) {
		// A fix they sent goes on waiting, as what it would be without the delisting.
		await ctx.db.patch("kit_reviews", kit.pendingReviewId, {
			kind: onShelf ? "update" : undefined,
		});
	} else {
		await waitAgain(ctx, kit, delisting);
	}
	for await (const version of versionsOf(ctx, kit._id)) {
		if (version.delistedAt === delisting.at) {
			await ctx.db.patch("kit_versions", version._id, {
				delistedAt: undefined,
			});
		}
	}
	const back = await ctx.db.get("kits", kit._id);
	if (back && onShelf) {
		await checkContent(ctx, back);
	}
	await noteStanding(ctx, kit, { kind: "relisted" });
	if (dismissed) {
		await ctx.db.patch("kit_delistings", delisting._id, { dismissed: true });
		if (kit.makerUserId) {
			await liftForDismissed(ctx, kit.makerUserId);
		}
	}
}
