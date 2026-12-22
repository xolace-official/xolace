import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * A kit's share link (#1240): what its id looks like, what it opens, and how it
 * closes. An id says nothing of the kit, its maker or who sent it.
 */

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
/** About 124 bits; at least 20, so an app's screen names mask it. */
const LENGTH = 24;
const UNBIASED_BELOW = Math.floor(256 / ALPHABET.length) * ALPHABET.length;

/** Made in an action, where `crypto.getRandomValues` is the platform's own, not a mutation's seeded generator. */
export function newShareId(): string {
	let id = "";
	while (id.length < LENGTH) {
		for (const byte of crypto.getRandomValues(new Uint8Array(LENGTH))) {
			if (byte < UNBIASED_BELOW && id.length < LENGTH) {
				id += ALPHABET[byte % ALPHABET.length];
			}
		}
	}
	return id;
}

export const kitLink = (shareId: string) =>
	`https://app.xolaceinc.com/kit/${shareId}`;

export function openLinkOf(ctx: QueryCtx, kitId: Id<"kits">) {
	return ctx.db
		.query("kit_links")
		.withIndex("by_kitId_and_closedAt", (q) =>
			q.eq("kitId", kitId).eq("closedAt", undefined)
		)
		.first();
}

/** Any link with this id, closed ones too: an id is never used twice. */
export function linkByShareId(ctx: QueryCtx, shareId: string) {
	return ctx.db
		.query("kit_links")
		.withIndex("by_shareId", (q) => q.eq("shareId", shareId))
		.unique();
}

/**
 * The kit a link opens, in its current version, whoever holds a copy of which:
 * on the shelf or link-only. Null for a closed or unknown link, and for a kit
 * delisted, withdrawn or taken down, which the reader can't tell apart.
 */
export async function linkedKit(
	ctx: QueryCtx,
	shareId: string
): Promise<{ kit: Doc<"kits">; version: Doc<"kit_versions"> } | null> {
	const link = await linkByShareId(ctx, shareId);
	const kit =
		link && link.closedAt === undefined
			? await ctx.db.get("kits", link.kitId)
			: null;
	if (
		!(kit?.liveVersionId && (kit.shelf === "listed" || kit.shelf === "none"))
	) {
		return null;
	}
	const version = await ctx.db.get("kit_versions", kit.liveVersionId);
	return version ? { kit, version } : null;
}

/**
 * Whether this kit is link-only to this person: off the shelf, so never
 * checked by Xolace, and someone else's. Their own kit asks them nothing.
 */
export const linkOnlyTo = (
	kit: Pick<Doc<"kits">, "makerUserId" | "shelf">,
	profileId: Id<"emotional_profiles">
): boolean => kit.shelf === "none" && kit.makerUserId !== profileId;

/**
 * A withdrawal of a link-only kit: its link closes for good and its maker's
 * name goes, while the copies people have stay. Sharing it again asks for a name
 * and a yes to their pieces, and makes a new link.
 */
export async function withdrawLink(
	ctx: MutationCtx,
	kitId: Id<"kits">
): Promise<void> {
	const now = Date.now();
	for (
		let link = await openLinkOf(ctx, kitId);
		link;
		link = await openLinkOf(ctx, kitId)
	) {
		await ctx.db.patch("kit_links", link._id, { closedAt: now });
	}
	await ctx.db.patch("kits", kitId, {
		agreedPieces: undefined,
		credit: { kind: "former" },
		withdrawnAt: now,
	});
}
