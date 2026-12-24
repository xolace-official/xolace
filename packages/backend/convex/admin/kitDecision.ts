import { ConvexError, type Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { contentAvailable } from "../kits/content";
import { endDelisting } from "../kits/delist";
import { dropContentReview } from "../kits/goneContent";
import { itemTakenDown, openLinkOf } from "../kits/links";
import { noteRemixListed } from "../kits/notices";
import { keepsLive, savedVersion } from "../kits/read";
import { openCaseOf } from "../kits/reportCases";
import { reviewedOn } from "../kits/reviews";
import { markSent } from "../kits/share";
import { takenWordsIn } from "../kits/takenWords";
import type { ReviewOutcome, reviewReasonValidator } from "../kits/validators";
import { KIT_REVIEW } from "../lib/shared";
import { needsOf } from "./enteredKit";

/** What a decision on a submission checks and writes (`./kits.ts` `decide`, #1244). */

export const refuse = (code: string, message: string) =>
	new ConvexError({ code, message });

/** What an approval needs still to be there; the kit it lists. */
async function approvable(
	ctx: QueryCtx,
	review: Doc<"kit_reviews">,
	kit: Doc<"kits">
): Promise<Doc<"kit_versions">> {
	const version = await ctx.db.get("kit_versions", review.versionId);
	if (!version || kit.shelf !== reviewedOn(review)) {
		throw refuse(
			"review_closed",
			"This kit has moved since: nothing to approve"
		);
	}
	if (await openCaseOf(ctx, kit._id)) {
		throw refuse("report_open", "This kit was reported: decide that first");
	}
	const takenDown = version.items.find(({ itemKey }) =>
		itemTakenDown(kit, itemKey)
	);
	if (takenDown) {
		throw refuse(
			"item_taken_down",
			`"${takenDown.name}" was taken down: it can't go back up`
		);
	}
	const from = await takenWordsIn(ctx, kit, version);
	if (from) {
		const [item] = from.items;
		throw refuse(
			"item_taken_down",
			`${item === undefined ? "Its name or “for when” line" : `"${item}"`} came from a kit or an item that was taken down. Ask for changes instead`
		);
	}
	const { makerUserId } = review;
	const maker =
		makerUserId &&
		(await ctx.db
			.query("users")
			.withIndex("by_emotional_profile", (q) =>
				q.eq("emotionalProfileId", makerUserId)
			)
			.unique());
	if (makerUserId && maker?.accountStatus !== "active") {
		throw refuse("maker_gone", "This maker's account isn't active any more");
	}
	for (const item of version.items) {
		if (!(await contentAvailable(ctx, item))) {
			throw refuse(
				"content_unavailable",
				`"${item.name}" opens something that's gone. Ask for changes instead`
			);
		}
	}
	return version;
}

/**
 * The version an approval makes live. An appeal can get through one that later
 * versions followed, which people may have by link: it then goes live as a copy
 * numbered after them, since only a higher number is offered (`newerVersion`).
 * `sentAt` when it goes out at once.
 */
async function madeNewest(
	ctx: MutationCtx,
	version: Doc<"kit_versions">,
	now: number,
	sentAt?: number
): Promise<Id<"kit_versions">> {
	const newest = await ctx.db
		.query("kit_versions")
		.withIndex("by_kit_and_number", (q) => q.eq("kitId", version.kitId))
		.order("desc")
		.first();
	if (!newest || newest.number === version.number) {
		return version._id;
	}
	const { _creationTime, _id, ...rest } = version;
	return await ctx.db.insert("kit_versions", {
		...rest,
		createdAt: now,
		delistedAt: undefined,
		number: newest.number + 1,
		sentAt,
	});
}

/**
 * Lists the version that was sent, whatever the kit has become since: it's now
 * the live one, anyone may hold it, and the credit is the one they agreed to.
 * A link that was open stays, and shows the full page. An update takes the place
 * of the version that was live, on its spot on the shelf, and is offered to
 * everyone who has the kit (`newerVersion`). What the maker saved after a version
 * that only an appeal got through waits to be sent, as any change to a listed
 * kit does (#1245). A fix puts a delisted kit back in its place, with the date it
 * first had, and what was wrong with the version before stays so (#1247).
 */
export async function listOnShelf(
	ctx: MutationCtx,
	review: Doc<"kit_reviews">,
	kit: Doc<"kits">,
	now: number
): Promise<void> {
	const version = await approvable(ctx, review, kit);
	const listed = kit.shelf === "listed";
	const delisting = await endDelisting(ctx, kit, now);
	// Off the shelf the live version is just what they last saved.
	const saved = keepsLive(kit) ? kit.pendingVersionId : kit.liveVersionId;
	const liveVersionId = await madeNewest(ctx, version, now, now);
	await markSent(ctx, liveVersionId, now);
	// The words were checked in the version they were sent in too, and in the one
	// that was live: copies of either stay unmarked.
	for (const id of [
		liveVersionId,
		version._id,
		...(listed && kit.liveVersionId ? [kit.liveVersionId] : []),
	]) {
		const checked = await ctx.db.get("kit_versions", id);
		if (checked) {
			await ctx.db.patch("kit_versions", id, {
				delistedAt: undefined,
				reviewedAt: checked.reviewedAt ?? now,
			});
		}
	}
	await dropContentReview(ctx, kit);
	await ctx.db.patch("kits", kit._id, {
		agreedPieces: withPieces(kit, version),
		coverKey: version.coverKey,
		credit: review.credit,
		listedAt: listed || delisting?.from === "listed" ? kit.listedAt : now,
		liveVersionId,
		needs: needsOf(kit, version),
		nothingLeft: undefined,
		pendingVersionId: saved === version._id ? undefined : saved,
		shelf: "listed",
		...(delisting ? { shelfRank: delisting.shelfRank } : {}),
		withdrawnAt: undefined,
	});
	if (kit.listedAt === undefined) {
		await noteRemixListed(ctx, kit._id);
	}
}

/**
 * Opens a delisted kit's link again, on the version that was sent (`link_fix`,
 * #1247), and nothing more: it doesn't go on the shelf, and stays unchecked to
 * whoever opens it, as any kit shared by link. What the maker saved since is
 * theirs to send. With its link closed meanwhile, they may share it anew.
 */
export async function reopenLink(
	ctx: MutationCtx,
	review: Doc<"kit_reviews">,
	kit: Doc<"kits">,
	now: number
): Promise<void> {
	const version = await approvable(ctx, review, kit);
	await endDelisting(ctx, kit, now);
	const link = await openLinkOf(ctx, kit._id);
	const opened = await madeNewest(ctx, version, now, now);
	await ctx.db.patch("kit_versions", opened, { delistedAt: undefined });
	if (link) {
		await ctx.db.patch("kit_links", link._id, { sentVersionId: opened });
		await markSent(ctx, opened, now);
	}
	// What they saved since an appealed version comes after it, or whoever takes
	// this one would never be offered it.
	const saved = (await savedVersion(ctx, kit)) ?? version;
	await ctx.db.patch("kits", kit._id, {
		agreedPieces: withPieces(kit, version),
		coverKey: saved.coverKey,
		credit: review.credit,
		liveVersionId:
			saved._id === version._id ? opened : await madeNewest(ctx, saved, now),
		pendingVersionId: undefined,
		shelf: "none",
	});
}

/** The pieces their maker agreed to by sending this version, with the ones before. */
const withPieces = (
	{ agreedPieces = [] }: Doc<"kits">,
	{ items }: Doc<"kit_versions">
): string[] => [
	...new Set([
		...agreedPieces,
		...items.flatMap((item) =>
			item.kind === "piece" ? [item.contentKey] : []
		),
	]),
];

/**
 * The reason and note as kept; refused when the maker would be left guessing.
 * `content_gone` is the server's to give, on the reviews it opened.
 */
export function decisionOf(args: {
	kind: Doc<"kit_reviews">["kind"];
	note?: string;
	outcome: ReviewOutcome;
	reason?: Infer<typeof reviewReasonValidator>;
}): Pick<Doc<"kit_reviews">, "note" | "reason"> {
	const note = args.note?.trim() || undefined;
	if ((note?.length ?? 0) > KIT_REVIEW.noteMaxChars) {
		throw refuse("invalid_args", "The note is too long");
	}
	if (args.outcome === "approved") {
		return { note };
	}
	if (args.kind === "content_gone") {
		return { note, reason: "content_gone" };
	}
	if (args.reason === "content_gone") {
		throw refuse("invalid_args", "Pick another reason: this one isn't yours");
	}
	if (!args.reason) {
		throw refuse("reason_needed", "Pick a reason: the maker reads it");
	}
	if (args.reason === "something_else" && !note) {
		throw refuse("reason_needed", "Say what in the note: the maker reads it");
	}
	return { note, reason: args.reason };
}
