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

/**
 * The link its maker shares a kit off the shelf by. One only ever made for the
 * shelf has nothing they sent, so it opens nothing and shares nothing.
 */
export async function sentLinkOf(ctx: QueryCtx, kitId: Id<"kits">) {
	const link = await openLinkOf(ctx, kitId);
	return link?.sentVersionId ? link : null;
}

/** Any link with this id, closed ones too: an id is never used twice. */
export function linkByShareId(ctx: QueryCtx, shareId: string) {
	return ctx.db
		.query("kit_links")
		.withIndex("by_shareId", (q) => q.eq("shareId", shareId))
		.unique();
}

/**
 * The version of a listed kit anyone may have: the live one, or none while
 * everything it opens is gone (`./goneContent.ts`).
 */
export const versionOnShelf = (
	kit: Pick<Doc<"kits">, "liveVersionId" | "nothingLeft">
): Id<"kit_versions"> | undefined =>
	kit.nothingLeft ? undefined : kit.liveVersionId;

/**
 * The version a kit's link opens: a shelf kit's live one, which Xolace
 * reviewed; off the shelf, the one its maker last sent, whose words passed the
 * check. So a new version stays home until it's checked and sent, and a kit
 * that leaves the shelf opens nothing until its maker sends it. Nor does one
 * whose every item opens something that's gone.
 */
function versionOpened(
	kit: Doc<"kits">,
	link: Doc<"kit_links">
): Id<"kit_versions"> | undefined {
	if (kit.shelf === "listed") {
		return versionOnShelf(kit);
	}
	return kit.shelf === "none" ? link.sentVersionId : undefined;
}

/**
 * The kit a link opens, on the shelf or link-only, whoever holds a copy of
 * which version. Null for a closed or unknown link, and for a kit delisted,
 * withdrawn or taken down, which the reader can't tell apart.
 */
export async function linkedKit(
	ctx: QueryCtx,
	shareId: string
): Promise<{
	kit: Doc<"kits">;
	linkId: Id<"kit_links">;
	version: Doc<"kit_versions">;
} | null> {
	const link = await linkByShareId(ctx, shareId);
	const kit =
		link && link.closedAt === undefined
			? await ctx.db.get("kits", link.kitId)
			: null;
	const versionId = link && kit ? versionOpened(kit, link) : undefined;
	const version = versionId && (await ctx.db.get("kit_versions", versionId));
	return link && kit && version ? { kit, linkId: link._id, version } : null;
}

/**
 * The version of a link-only kit that someone who added it may still take
 * from: what the very link they came by opens now. Once that one is closed it's
 * the version they have, however often the maker shares again (#1240). Never one
 * older than theirs: they may have taken a later one from the shelf since.
 */
export async function versionForHolder(
	ctx: QueryCtx,
	install: Doc<"kit_installs">
): Promise<Id<"kit_versions">> {
	const link =
		install.linkId && (await ctx.db.get("kit_links", install.linkId));
	const sent =
		link && link.closedAt === undefined ? link.sentVersionId : undefined;
	const version = sent && (await ctx.db.get("kit_versions", sent));
	return version && version.number > install.version
		? version._id
		: install.versionId;
}

/**
 * The version an item they removed comes back from (`restoreItem`): the kit's
 * current one, which for its maker is what they last saved, or on someone
 * else's link-only kit the one they may take.
 */
export async function restoredFrom(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	install: Doc<"kit_installs">
): Promise<Doc<"kit_versions"> | null> {
	const saved =
		kit.makerUserId === install.emotionalProfileId
			? kit.pendingVersionId
			: undefined;
	const byLink =
		kit.shelf === "none" && kit.makerUserId !== install.emotionalProfileId;
	const current = byLink
		? await versionForHolder(ctx, install)
		: (saved ?? kit.liveVersionId);
	return await ctx.db.get("kit_versions", current ?? install.versionId);
}

/**
 * Whether anything they removed from their copy may come back now: not from a
 * delisted kit, whose words nobody new should get, but to its maker (#1247).
 */
export const mayAddBack = (
	kit: Pick<Doc<"kits">, "makerUserId" | "shelf">,
	profileId: Id<"emotional_profiles">
): boolean => kit.shelf !== "delisted" || kit.makerUserId === profileId;

/** Whether this item of the kit was taken down (#1248): no copy has it any more, or gets it back. */
export const itemTakenDown = (
	kit: Pick<Doc<"kits">, "itemsTakenDown">,
	itemKey: string
): boolean => kit.itemsTakenDown?.includes(itemKey) === true;

/** Whether a version still has an item that was taken down, so it can go to no one. */
export const holdsTakenDown = (
	kit: Pick<Doc<"kits">, "itemsTakenDown">,
	{ items }: { items: readonly { itemKey: string }[] }
): boolean => items.some(({ itemKey }) => itemTakenDown(kit, itemKey));

/**
 * Whether the model must not read this version's words for this person: someone
 * else's, and delisted while it said them (#1247). They stay out until it's
 * relisted; a copy that never took the fixed version keeps them out for good.
 */
export const keptFromAi = (
	kit: Pick<Doc<"kits">, "makerUserId">,
	version: Pick<Doc<"kit_versions">, "delistedAt">,
	profileId: Id<"emotional_profiles">
): boolean => kit.makerUserId !== profileId && version.delistedAt !== undefined;

/**
 * Whether anyone may make their own kit from a copy of this version (#1239): not
 * while the kit is delisted or once it's taken down, nor once this version was
 * delisted, its maker included (#1247). The new kit could be shared by link with nobody having looked at it,
 * and its words would read as its new maker's own to Talk.
 */
export const mayRemix = (
	kit: Pick<Doc<"kits">, "shelf">,
	version: Pick<Doc<"kit_versions">, "delistedAt">
): boolean =>
	kit.shelf !== "delisted" &&
	kit.shelf !== "taken_down" &&
	version.delistedAt === undefined;

/**
 * Whether a kit off the shelf says, in this version, words Xolace never checked:
 * so to whoever looks, its maker too. Once reviewed they stay checked, whatever
 * the kit does next (#1246).
 */
export const offShelfUnchecked = (
	kit: Pick<Doc<"kits">, "shelf">,
	version: Pick<Doc<"kit_versions">, "reviewedAt">
): boolean =>
	(kit.shelf === "none" || kit.shelf === "delisted") &&
	version.reviewedAt === undefined;

/**
 * Whether this version is link-only to this person: words Xolace never checked,
 * in someone else's kit. It's the version that counts, not the kit: a copy
 * added by link stays so once the kit is on the shelf, until its holder takes a
 * version that was reviewed (#1245), and one that was reviewed isn't once the kit
 * leaves the shelf (#1246). Their own kit asks them nothing.
 */
export const linkOnlyTo = (
	kit: Pick<Doc<"kits">, "liveVersionId" | "makerUserId" | "shelf">,
	version: Pick<Doc<"kit_versions">, "_id" | "reviewedAt">,
	profileId: Id<"emotional_profiles">
): boolean =>
	kit.makerUserId !== profileId &&
	(offShelfUnchecked(kit, version) ||
		// The live one may have been listed before `reviewedAt` was kept.
		(version.reviewedAt === undefined && version._id !== kit.liveVersionId));

/**
 * A withdrawal of a link-only kit, and part of one of a shelf kit
 * (`./withdraw.ts`): its link closes for good and its maker's name goes, while
 * the copies people have stay. Sharing it again asks for a name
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
