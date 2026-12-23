import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { dropContentReview } from "./goneContent";
import { withdrawLink } from "./links";
import { savedVersion } from "./read";
import { callOffReview } from "./reviews";

/**
 * Takes a kit off the shelf, or a link-only one out of reach (`./delist.ts`), into
 * the state it's left in, and calls off whatever waits in the Queue about it.
 * Copies people have stay. It leaves the link's row, the credit and a version that
 * waited as they are, since a delisted kit may come back with them; `withdrawKit`
 * ends those too.
 */
export async function leaveShelf(
	ctx: MutationCtx,
	kit: Doc<"kits">,
	shelf: Exclude<Doc<"kits">["shelf"], "listed">
): Promise<void> {
	await callOffReview(ctx, kit);
	await dropContentReview(ctx, kit);
	await ctx.db.patch("kits", kit._id, {
		nothingLeft: undefined,
		shelf,
		shelfRank: undefined,
	});
}

/**
 * A withdrawal: by its maker, by their account's deletion, or by an admin for a
 * team or partner kit (#1246). The kit is off the shelf, its link is closed for
 * good and its credit reads "a former maker", while the copies people have stay
 * as they were. What its maker saved last is theirs again to change, share by a
 * new link or send for review, as with any kit that isn't on the shelf.
 */
export async function withdrawKit(
	ctx: MutationCtx,
	kit: Doc<"kits">
): Promise<void> {
	const saved = await savedVersion(ctx, kit);
	await leaveShelf(ctx, kit, "none");
	await withdrawLink(ctx, kit._id);
	// Off the shelf the live version is the one last saved.
	await ctx.db.patch("kits", kit._id, {
		...(saved
			? { coverKey: saved.coverKey, liveVersionId: saved._id }
			: undefined),
		pendingVersionId: undefined,
	});
}
