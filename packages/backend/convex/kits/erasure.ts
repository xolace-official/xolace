import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { anyKitToolInstall } from "../memory/items";
import { delistingOf } from "./delist";
import { openLinkOf, withdrawLink } from "./links";
import { neverShared } from "./neverShared";
import { dropMakerTools } from "./ownTools";
import { purgeInstall, purgeLeftOverTools, purgePage } from "./purge";
import { drainReviews, drainStandingNotes } from "./reviewErasure";
import { decidedVersions, stripVersion } from "./reviewRecord";
import { dropFlags } from "./watch";
import { withdrawKit } from "./withdraw";

const BATCH = 50;

/**
 * Deletes a kit only its maker ever had (`neverShared`): its versions, then
 * the kit. Any other kit is left alone, and answers false.
 */
export async function deleteUnsharedKit(
	ctx: MutationCtx,
	kit: Doc<"kits">
): Promise<boolean> {
	if (!neverShared(kit)) {
		return false;
	}
	await deleteKit(ctx, kit);
	return true;
}

/**
 * Whether only its maker and a reviewer ever had it: one sent for review that
 * never got on the shelf (#1244), or taken back. Not a draft while its maker is
 * here, but nobody else's, so it goes when they do (`eraseReviewedKit`).
 */
const onlyReviewed = (kit: Doc<"kits">): boolean =>
	kit.shelf === "none" &&
	kit.linkedAt === undefined &&
	kit.listedAt === undefined;

async function deleteKit(ctx: MutationCtx, kit: Doc<"kits">): Promise<void> {
	for await (const version of ctx.db
		.query("kit_versions")
		.withIndex("by_kit_and_number", (q) => q.eq("kitId", kit._id))) {
		await ctx.db.delete("kit_versions", version._id);
	}
	await dropFlags(ctx, kit._id);
	await ctx.db.delete("kits", kit._id);
}

/**
 * A kit only its maker and staff ever had (`onlyReviewed`): it goes, but for the
 * versions staff decided on, stripped (`./reviewRecord.ts`). Those stay with a
 * kit that's nobody's and opens nothing, so only the review leads to them.
 */
async function eraseReviewedKit(
	ctx: MutationCtx,
	kit: Doc<"kits">
): Promise<void> {
	const decided = await decidedVersions(ctx, kit._id);
	if (decided.size === 0) {
		await deleteKit(ctx, kit);
		return;
	}
	for await (const version of ctx.db
		.query("kit_versions")
		.withIndex("by_kit_and_number", (q) => q.eq("kitId", kit._id))) {
		const namesPerson = decided.get(version._id);
		if (namesPerson === undefined) {
			await ctx.db.delete("kit_versions", version._id);
		} else {
			await stripVersion(ctx, version, namesPerson);
		}
	}
	await ctx.db.patch("kits", kit._id, {
		agreedPieces: undefined,
		ancestorKitIds: undefined,
		credit: { kind: "former" },
		liveVersionId: undefined,
		makerUserId: undefined,
		pendingVersionId: undefined,
		remixOfKitId: undefined,
		shareCheck: undefined,
	});
}

/**
 * The versions of a shared kit its maker saved and never sent (#1243): words
 * only they ever saw. The kit goes back to the newest one anyone may hold. The
 * version a link was opening before `sentAt` was kept counts as sent. A kit on
 * the shelf, or taken off it by the team, keeps its live version, and lets go of the one that waited behind it, in review or not (#1245). A version a
 * reviewer decided on stays as the record of that, for staff alone, stripped
 * (`./reviewRecord.ts`). Answers how many went or were stripped, at most `BATCH`.
 */
async function dropUnsentVersions(
	ctx: MutationCtx,
	kit: Doc<"kits">
): Promise<number> {
	// A withdrawn one's live version is what its maker last saved, sent or not.
	const keepsLive = kit.shelf !== "none";
	const opened = new Set<Id<"kit_versions"> | undefined>(
		keepsLive ? [kit.liveVersionId] : []
	);
	for await (const link of ctx.db
		.query("kit_links")
		.withIndex("by_kitId_and_closedAt", (q) => q.eq("kitId", kit._id))) {
		opened.add(link.sentVersionId);
	}
	const wasSent = (version: Doc<"kit_versions">) =>
		version.sentAt !== undefined || opened.has(version._id);
	const versions = () =>
		ctx.db
			.query("kit_versions")
			.withIndex("by_kit_and_number", (q) => q.eq("kitId", kit._id))
			.order("desc");
	let newest: Doc<"kit_versions"> | undefined;
	for await (const version of versions()) {
		if (wasSent(version)) {
			newest = version;
			break;
		}
	}
	if (!newest) {
		return 0;
	}
	const decided = await decidedVersions(ctx, kit._id);
	let changed = 0;
	for await (const version of versions()) {
		if (wasSent(version)) {
			continue;
		}
		const namesPerson = decided.get(version._id);
		if (namesPerson === undefined) {
			await ctx.db.delete("kit_versions", version._id);
			changed += 1;
		} else if (await stripVersion(ctx, version, namesPerson)) {
			changed += 1;
		}
		if (changed === BATCH) {
			break;
		}
	}
	await ctx.db.patch("kits", kit._id, {
		...(keepsLive
			? {}
			: { coverKey: newest.coverKey, liveVersionId: newest._id }),
		pendingVersionId: undefined,
		shareCheck: undefined,
	});
	return changed;
}

/** What the team wrote to them on a review, a delisting or a takedown. */
const drainStaffWords = async (
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> =>
	(await drainReviews(ctx, profileId)) ||
	(await drainStandingNotes(ctx, profileId));

/**
 * A data wipe, and account deletion's first step: a review that's waiting is
 * called off (`./reviewErasure.ts`), the kits they made that nobody else had
 * go, words and all, but for what staff decided on, and the links to the ones they shared close for
 * good, their name with them (#1240), and any version they never sent goes
 * (#1243), a new version of a shelf kit too (#1245). None keeps which tools were
 * theirs. A shelf kit's link stays with the kit, as it's listed. Returns true
 * while more remain.
 */
export async function drainUnsharedKits(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	await dropMakerTools(ctx, profileId);
	if (await drainStaffWords(ctx, profileId)) {
		return true;
	}
	const unlisted = ctx.db
		.query("kits")
		.withIndex("by_maker_and_shelf", (q) =>
			q.eq("makerUserId", profileId).eq("shelf", "none")
		);
	// Counts what changed, not what was read: the shared ones stay, and a batch
	// of them must neither hide the rest nor ask for another run forever.
	let changed = 0;
	for await (const kit of unlisted) {
		if (onlyReviewed(kit)) {
			await eraseReviewedKit(ctx, kit);
			changed += 1;
			continue;
		}
		const linked = await openLinkOf(ctx, kit._id);
		if (linked) {
			await withdrawLink(ctx, kit._id);
		}
		changed += (await dropUnsentVersions(ctx, kit)) + (linked ? 1 : 0);
		if (changed >= BATCH) {
			return true;
		}
	}
	for (const shelf of [
		"listed",
		"delisted",
		"withdrawn",
		"taken_down",
	] as const) {
		for await (const kit of ctx.db
			.query("kits")
			.withIndex("by_maker_and_shelf", (q) =>
				q.eq("makerUserId", profileId).eq("shelf", shelf)
			)) {
			// One shared by link closes for good, delisted or not.
			if (
				(await delistingOf(ctx, kit))?.from === "none" &&
				(await openLinkOf(ctx, kit._id))
			) {
				await withdrawLink(ctx, kit._id);
				changed += 1;
			}
			changed += await dropUnsentVersions(ctx, kit);
			if (changed >= BATCH) {
				return true;
			}
		}
	}
	return false;
}

/**
 * Account deletion: the kits a person shared stay with everyone who installed
 * them, credited to "a former maker", and lose the maker's id, once
 * `drainUnsharedKits` has taken the rest. One on the shelf is withdrawn, and a
 * delisted one can only go back to the copies people have. Returns true while more remain.
 */
export async function releaseKitsForDeletion(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	if (
		(await drainReviews(ctx, profileId, { forget: true })) ||
		(await drainUnsharedKits(ctx, profileId))
	) {
		return true;
	}
	const made = await ctx.db
		.query("kits")
		.withIndex("by_maker", (q) => q.eq("makerUserId", profileId))
		.take(BATCH);
	for (const kit of made) {
		if (kit.shelf === "listed") {
			await withdrawKit(ctx, kit);
		}
		// It stays delisted, but with its maker gone it never goes back on the shelf.
		if (kit.delistingId) {
			await withdrawLink(ctx, kit._id);
			await ctx.db.patch("kit_delistings", kit.delistingId, { from: "none" });
		}
		await ctx.db.patch("kits", kit._id, {
			credit: { kind: "former" },
			makerUserId: undefined,
		});
	}
	return made.length === BATCH;
}

/**
 * Account deletion and a data wipe: every installed kit, through the one kit
 * purge (`./purge.ts`), as uninstall runs it, then one batch of whatever purge
 * is still running per call, then any kit tool no installed kit points at any
 * more gets a purge too. Memory's own drain leaves kit tools to this. Returns
 * true while more remain.
 *
 * Convex allows one paginated query per function, and a purge batch runs one:
 * this calls `purgePage` at most once, and nothing else in the wipe or
 * deletion mutation may paginate.
 */
export async function drainKitInstalls(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const installs = await ctx.db
		.query("kit_installs")
		.withIndex("by_emotionalProfileId_and_kitId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(BATCH);
	for (const install of installs) {
		// Erasure runs the batches below, one per call; a scheduled step
		// would page the same tools beside it.
		await purgeInstall(ctx, install, { schedule: false });
	}
	if (installs.length === BATCH) {
		return true;
	}
	const runningPurge = () =>
		ctx.db
			.query("kit_purges")
			.withIndex("by_emotionalProfileId", (q) =>
				q.eq("emotionalProfileId", profileId)
			)
			.first();
	if (!(await runningPurge())) {
		const leftOver = await anyKitToolInstall(ctx, profileId);
		if (leftOver) {
			await purgeLeftOverTools(ctx, profileId, leftOver);
		}
	}
	const running = await runningPurge();
	if (!running) {
		return false;
	}
	await purgePage(ctx, running);
	return true;
}
