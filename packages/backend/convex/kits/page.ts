import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import type { AgeSubject } from "../age/status";
import { requireAuth } from "../lib/auth";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { memoryAccess } from "../memory/gate";
import { isPaused, xolacerOpenTo } from "../xolacers/read";
import { contentAvailable } from "./content";
import { delistingOf } from "./delist";
import { howItsGoing, howItsGoingValidator } from "./howItsGoing";
import {
	installedReachOut,
	installedReachOutValidator,
	installOf,
	inTheirWords,
	itemNamed,
	KEPT_FOR_COPIES,
	makersItem,
	shownUnchecked,
} from "./installItems";
import {
	holdsTakenDown,
	itemTakenDown,
	linkedKit,
	mayAddBack,
	mayRemix,
	sentLinkOf,
} from "./links";
import { isBlocked, makerBlockFor } from "./makerBlocks";
import { neverShared } from "./neverShared";
import {
	type ClientItem,
	clientItem,
	clientNeeds,
	keepsLive,
	listedKit,
	ownKit,
	savedVersion,
} from "./read";
import { clientMaker, remixOf } from "./remix";
import { reviewNews, reviewNewsValidator, turnedDown } from "./reviews";
import { makerPaused } from "./standing";
import { alreadyReviewed, linkFixOnly, linkFixToSend } from "./submission";
import { kitsEnabled } from "./switch";
import { takedownOf } from "./takedown";
import {
	carriesTakenDown,
	liveCarriesTakenDown,
	takenWordsIn,
} from "./takenWords";
import { restoredFrom } from "./updates";
import {
	clientItemValidator,
	clientMakerValidator,
	clientNeedValidator,
	type InstallItem,
	type KitItem,
	remixOfValidator,
	takedownReasonValidator,
	whyReasonValidator,
} from "./validators";

const closed = { kind: "closed" as const };

interface ShownKit {
	install: Doc<"kit_installs"> | null;
	kit: Doc<"kits">;
	version: Doc<"kit_versions">;
}

/**
 * The kit and version a page shows, by the kit's id: their own copy's version
 * when they have one (a delisting or withdrawal leaves copies alone), else one
 * they made as they last saved it, or the live version of a kit on the shelf.
 * One of theirs that was taken down still opens, to say why (`makersOwn`).
 */
async function kitById(
	ctx: QueryCtx,
	kitId: string,
	profileId: Id<"emotional_profiles">
): Promise<ShownKit | null> {
	const id = ctx.db.normalizeId("kits", kitId);
	const kit = id ? await ctx.db.get("kits", id) : null;
	if (!kit) {
		return null;
	}
	const install = await installOf(ctx, profileId, kit._id);
	if (kit.shelf === "taken_down" && kit.makerUserId === profileId) {
		const version = await savedVersion(ctx, kit);
		return version ? { install: null, kit, version } : null;
	}
	if (install && KEPT_FOR_COPIES.has(kit.shelf)) {
		const version = await ctx.db.get("kit_versions", install.versionId);
		return version ? { install, kit, version } : null;
	}
	const live =
		(await ownKit(ctx, kit, profileId)) ?? (await listedKit(ctx, kit));
	return live ? { ...live, install } : null;
}

/**
 * By a share link's id (#1240): the version it opens, whichever version their
 * copy has, and nothing once the link is closed.
 */
async function kitByLink(
	ctx: QueryCtx,
	shareId: string,
	profileId: Id<"emotional_profiles">
): Promise<ShownKit | null> {
	const linked = await linkedKit(ctx, shareId);
	return linked
		? { ...linked, install: await installOf(ctx, profileId, linked.kit._id) }
		: null;
}

/**
 * What of it is left for someone who blocked its maker (#1253): their own copy
 * as they have it, by a link too, or nothing.
 */
async function pastBlock(
	ctx: QueryCtx,
	shown: ShownKit | null,
	profileId: Id<"emotional_profiles">
): Promise<ShownKit | null> {
	if (!(shown && (await isBlocked(ctx, profileId, shown.kit)))) {
		return shown;
	}
	const { install, kit } = shown;
	const version =
		install && (await ctx.db.get("kit_versions", install.versionId));
	return version ? { install, kit, version } : null;
}

/**
 * The items a page draws: the shown version's, except that on their installed
 * kit each is as they hold it. That's from the version its entry took, which can
 * be ahead of the kit's for an item added back (#1236), in their own words once
 * they edited it, and after the rest come the items the maker has since dropped,
 * which stay theirs (#1243).
 */
export async function itemsShown(
	ctx: QueryCtx,
	version: Doc<"kit_versions">,
	install: Doc<"kit_installs"> | null,
	/** Whose words an edited item has: `sayableItem` for what an AI will read. */
	inWords: typeof inTheirWords = inTheirWords
): Promise<KitItem[]> {
	if (install?.versionId !== version._id) {
		return version.items;
	}
	const items: KitItem[] = [];
	for (const item of version.items) {
		const entry = install.items.find((e) => e.itemKey === item.itemKey);
		items.push(
			entry ? await heldItem(ctx, install, entry, item, inWords) : item
		);
	}
	for (const entry of droppedFrom(version, install)) {
		const item = await makersItem(ctx, install.kitId, entry);
		if (item) {
			items.push(await heldItem(ctx, install, entry, item, inWords));
		}
	}
	return items;
}

async function heldItem(
	ctx: QueryCtx,
	install: Doc<"kit_installs">,
	entry: InstallItem,
	item: KitItem,
	inWords: typeof inTheirWords
): Promise<KitItem> {
	// A removed one is drawn as it would come back.
	if (entry.removed) {
		return item;
	}
	const makers =
		entry.version === install.version
			? item
			: ((await makersItem(ctx, install.kitId, entry)) ?? item);
	return await inWords(ctx, install.emotionalProfileId, entry, makers);
}

/** What their copy still holds and this version of the kit no longer has. */
const droppedFrom = (
	version: Doc<"kit_versions">,
	install: Doc<"kit_installs">
): InstallItem[] =>
	install.items.filter(
		(entry) =>
			!(entry.removed || version.items.some((i) => i.itemKey === entry.itemKey))
	);

const installedToolValidator = v.object({
	/** The maker's newer version no longer has it; it stays theirs (#1243). */
	dropped: v.optional(v.literal(true)),
	/** In their own words: "Use the maker's version" gives them the maker's. */
	edited: v.optional(v.literal(true)),
	itemKey: v.string(),
	/** A reach out slot's fill; absent while unfilled (#1235). */
	reachOut: v.optional(installedReachOutValidator),
	/** A timer item's minutes, once they set their own (#1235). */
	timerMinutes: v.optional(v.number()),
	toolId: v.id("memory_items"),
});
type InstalledTool = Infer<typeof installedToolValidator>;

/**
 * Their copy's items: each one's tool, plus a timer's minutes they set and a
 * reach out slot's fill (#1235). A slot whose person is forgotten, erased or
 * behind personal memory off reads as unfilled.
 */
async function installedTools(
	ctx: QueryCtx,
	{ install, kit, version }: ShownKit & { install: Doc<"kit_installs"> },
	now: number
) {
	// By a link, the page can show another version than their copy's, in the
	// maker's words.
	const theirs = install.versionId === version._id;
	const dropped = new Set(theirs ? droppedFrom(version, install) : []);
	const access = await memoryAccess(
		ctx,
		install.emotionalProfileId,
		"rememberScreen"
	);
	const tools: InstalledTool[] = [];
	for (const entry of install.items) {
		if (entry.removed || itemTakenDown(kit, entry.itemKey)) {
			continue;
		}
		const reachOut = await installedReachOut(ctx, access, entry, now);
		tools.push({
			...(dropped.has(entry) ? { dropped: true as const } : {}),
			...(theirs && entry.userEditedAt !== undefined
				? { edited: true as const }
				: {}),
			itemKey: entry.itemKey,
			toolId: entry.toolId,
			...(entry.timerMinutes === undefined
				? {}
				: { timerMinutes: entry.timerMinutes }),
			...(reachOut ? { reachOut } : {}),
		});
	}
	return tools;
}

/**
 * That their kit was delisted (#1247): by the team, with what to fix, or by a
 * report nobody has looked at yet, which is all it says. `linkOnly` when it was
 * shared by link and not on the shelf, and `linkFix` when a fix of it opens that
 * link again and nothing more, since they can't put it on the shelf. `item` names
 * the one that was taken down (#1248): only a version without it goes back.
 */
const delistedValidator = v.object({
	by: v.union(v.literal("report"), v.literal("team")),
	item: v.optional(v.string()),
	linkFix: v.optional(v.literal(true)),
	linkOnly: v.optional(v.literal(true)),
	note: v.optional(v.string()),
	/** Their submissions are paused, so a fix waits until an admin lifts that (#1248). */
	paused: v.optional(v.literal(true)),
	reason: v.optional(whyReasonValidator),
});

const takenDownValidator = v.object({
	note: v.optional(v.string()),
	reason: takedownReasonValidator,
});

const heldBackValidator = v.object({
	forWhen: v.optional(v.literal(true)),
	/** The items' names, as their kit has them. */
	items: v.array(v.string()),
	name: v.optional(v.literal(true)),
});

const pageFields = {
	/** A kit of theirs they may change (`kits.make.saveVersion`, #1243). */
	canEdit: v.optional(v.literal(true)),
	/** They may make their own from their copy of someone else's (`mayRemix`, #1239). */
	canRemix: v.optional(v.literal(true)),
	/** They may send its link on (#1240): `kits.share.link` takes the same id. */
	canShare: v.boolean(),
	/**
	 * They may send it for review: to put it on the shelf (`kits.review.start`,
	 * #1244), or with `delisted.linkFix` for its link (`kits.linkFix.send`, #1247).
	 */
	canSubmit: v.optional(v.literal(true)),
	/** A kit of theirs that's off the shelf, its link closed, until it's fixed. */
	delisted: v.optional(delistedValidator),
	/**
	 * What a remix of theirs has from a kit or an item that was taken down since:
	 * it's theirs to use, and goes to no one else until that's out (#1248).
	 */
	heldBack: v.optional(heldBackValidator),
	/** A kit of theirs that others could have added: its numbers, as of Monday (#1254). */
	howItsGoing: v.optional(howItsGoingValidator),
	/** Their copy, when they've added the kit. */
	installed: v.optional(
		v.object({
			installId: v.id("kit_installs"),
			/** "Don't suggest from this kit" is on (#1251). */
			offersOff: v.optional(v.literal(true)),
			/** Items they removed from their copy and can add back, by key (#1236). */
			removed: v.optional(v.array(v.string())),
			tools: v.array(installedToolValidator),
		})
	),
	isMaker: v.boolean(),
	kit: v.object({
		coverKey: v.string(),
		forWhen: v.string(),
		id: v.id("kits"),
		items: v.array(clientItemValidator),
		maker: clientMakerValidator,
		name: v.string(),
		needs: v.array(clientNeedValidator),
		remixOf: v.optional(remixOfValidator),
		version: v.number(),
	}),
	/**
	 * They may block the person who made it (`kits.blocks.block`, #1253), or did:
	 * that only on their copy, and `kits.blocks.unblock` undoes it.
	 */
	makerBlock: v.optional(v.union(v.literal("blocked"), v.literal("can_block"))),
	/** A kit of theirs no one else has ever had: removing it deletes it. */
	neverShared: v.optional(v.literal(true)),
	/**
	 * A shelf kit of theirs that's closed to everyone else because nothing in it
	 * opens any more (`./goneContent.ts`): it opens again with an approved new
	 * version, or once something is back.
	 */
	nothingLeft: v.optional(v.literal(true)),
	/** A kit of theirs that's on the shelf: what they save waits for review (#1245). */
	onShelf: v.optional(v.literal(true)),
	/**
	 * The review they have something to hear of (`reviewNews`): one that waits,
	 * or what was asked for, with why. Theirs alone.
	 */
	review: v.optional(reviewNewsValidator),
	/** A kit of theirs, off the shelf, whose link is open: they can stop sharing. */
	sharing: v.optional(v.literal(true)),
	/** A kit of theirs that was taken down for good, and why (#1248): it has no items. */
	takenDown: v.optional(takenDownValidator),
	/**
	 * Its open link still opens an older version than theirs (#1243): nobody gets
	 * their changes until they send it again (`kits.share.link`).
	 */
	unsent: v.optional(v.literal(true)),
	/**
	 * Its maker is a Xolacer whose profile this person may open, where their kits
	 * are listed too (`./xolacer.ts`, #1246). The one maker a client is told of:
	 * the profile is public, and only what they made as a Xolacer leads to it.
	 */
	xolacerProfileId: v.optional(v.id("emotional_profiles")),
};

/**
 * What they removed from their copy, by key: what `restoreItem` can give back,
 * and what's gone, dropped by the maker since, taken down or the kit delisted,
 * which isn't drawn at all.
 */
async function removedItems(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	install: Doc<"kit_installs">
): Promise<{ canComeBack: string[]; gone: ReadonlySet<string> }> {
	const keys = install.items.filter((e) => e.removed).map((e) => e.itemKey);
	const from =
		keys.length > 0 && mayAddBack(kit, install.emotionalProfileId)
			? await restoredFrom(ctx, kit, install)
			: null;
	const has = (key: string) =>
		!itemTakenDown(kit, key) &&
		from?.items.some((item) => item.itemKey === key) === true;
	return {
		canComeBack: keys.filter(has),
		gone: new Set(keys.filter((key) => !has(key))),
	};
}

/**
 * Whether its maker has a version to send. Off the shelf a rejection stands but
 * for an appeal; on it or delisted, there's only something to send once they saved a version
 * that nobody has decided on yet, or that another name could settle (#1245).
 */
async function maySend(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	linkFix: boolean
): Promise<boolean> {
	const id = keepsLive(kit) ? kit.pendingVersionId : kit.liveVersionId;
	const version = id && (await ctx.db.get("kit_versions", id));
	if (!version || (await carriesTakenDown(ctx, kit, version))) {
		return false;
	}
	if (!keepsLive(kit)) {
		return !(await turnedDown(ctx, kit));
	}
	if (linkFix) {
		return await linkFixToSend(ctx, { kit, version });
	}
	if (kit.shelf === "delisted" && (await turnedDown(ctx, kit))) {
		return false;
	}
	const decided = await alreadyReviewed(ctx, { kit, version });
	return decided === null || decided.creditHelps;
}

/** Whether they may send its link on (`share.target`). */
async function mayShare(
	ctx: QueryCtx,
	{ kit, version }: ShownKit,
	{ byLink, isMaker }: { byLink: boolean; isMaker: boolean }
): Promise<boolean> {
	const open =
		(kit.shelf === "listed" && !kit.nothingLeft) ||
		(kit.shelf === "none" &&
			(isMaker || byLink) &&
			!holdsTakenDown(kit, version));
	return open && !(isMaker && (await liveCarriesTakenDown(ctx, kit)));
}

/** That they may make their own from their copy of someone else's kit. */
async function remixable(
	ctx: QueryCtx,
	{ install, kit }: ShownKit,
	profileId: Id<"emotional_profiles">
): Promise<{ canRemix?: true }> {
	// By a link the page can show another version than their copy's.
	const version =
		install &&
		kit.makerUserId !== profileId &&
		(await ctx.db.get("kit_versions", install.versionId));
	return version && mayRemix(kit, version) ? { canRemix: true } : {};
}

async function whyDelisted(
	ctx: QueryCtx,
	{ admin, from, kitId, note, reason, takedownId }: Doc<"kit_delistings">,
	{ linkFix, paused }: { linkFix: boolean; paused: boolean }
): Promise<Infer<typeof delistedValidator>> {
	const takedown =
		takedownId && (await ctx.db.get("kit_takedowns", takedownId));
	const item =
		takedown?.itemKey && (await itemNamed(ctx, kitId, takedown.itemKey));
	return {
		by: admin ? "team" : "report",
		...(item ? { item } : {}),
		...(linkFix ? { linkFix: true } : {}),
		...(from === "none" ? { linkOnly: true } : {}),
		...(admin ? { note, reason } : {}),
		...(paused ? { paused: true } : {}),
	};
}

/** Why a kit of theirs was taken down. */
async function whyTakenDown(
	ctx: QueryCtx,
	kitId: Id<"kits">
): Promise<{ takenDown?: Infer<typeof takenDownValidator> }> {
	const takedown = await takedownOf(ctx, kitId);
	return takedown
		? { takenDown: { note: takedown.note, reason: takedown.reason } }
		: {};
}

/** What only the maker of a kit is told of it. */
async function makersOwn(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	maker: AgeSubject,
	now: number
): Promise<{
	canEdit?: true;
	canSubmit?: true;
	delisted?: Infer<typeof delistedValidator>;
	heldBack?: Infer<typeof heldBackValidator>;
	neverShared?: true;
	nothingLeft?: true;
	onShelf?: true;
	review?: Infer<typeof reviewNewsValidator>;
	sharing?: true;
	takenDown?: Infer<typeof takenDownValidator>;
	unsent?: true;
}> {
	if (kit.shelf === "taken_down") {
		return await whyTakenDown(ctx, kit._id);
	}
	if (kit.shelf !== "none" && !keepsLive(kit)) {
		return {};
	}
	const saved = await savedVersion(ctx, kit);
	const heldBack = saved && (await takenWordsIn(ctx, kit, saved));
	const review = await reviewNews(ctx, kit);
	const linkFix = await linkFixOnly(ctx, maker, kit, now);
	const paused =
		kit.shelf === "delisted" &&
		!linkFix &&
		(await makerPaused(ctx, maker.profile._id));
	const told = {
		// In review it's taken back first (`review.takeBack`).
		...(kit.pendingReviewId ? {} : { canEdit: true as const }),
		...(!(kit.pendingReviewId || paused) && (await maySend(ctx, kit, linkFix))
			? { canSubmit: true as const }
			: {}),
		...(heldBack ? { heldBack } : {}),
		...(review ? { review } : {}),
	};
	if (kit.shelf === "listed") {
		return {
			...told,
			...(kit.nothingLeft ? { nothingLeft: true } : {}),
			onShelf: true,
		};
	}
	const delisting = await delistingOf(ctx, kit);
	if (delisting) {
		return {
			...told,
			delisted: await whyDelisted(ctx, delisting, { linkFix, paused }),
		};
	}
	const link = await sentLinkOf(ctx, kit._id);
	return {
		...told,
		...(neverShared(kit) ? { neverShared: true } : {}),
		...(link ? { sharing: true } : {}),
		...(link && link.sentVersionId !== kit.liveVersionId
			? { unsent: true }
			: {}),
	};
}

/**
 * The Xolacer whose kit it is, for whoever may open their profile. Off the shelf
 * none: they agreed to be found from a kit that's on it.
 */
async function xolacerBehind(
	ctx: QueryCtx,
	{ makerUserId, shelf }: Doc<"kits">,
	viewerId: Id<"emotional_profiles">
): Promise<{ xolacerProfileId?: Id<"emotional_profiles"> }> {
	const open =
		makerUserId &&
		shelf === "listed" &&
		(await xolacerOpenTo(ctx, viewerId, makerUserId));
	// Nor while their page is off, which only they aren't told.
	return open && (viewerId === makerUserId || !isPaused(open))
		? { xolacerProfileId: makerUserId }
		: {};
}

/** The items the page draws: none of a kit taken down, nor one that's gone or was taken down (#1248). */
async function itemsDrawn(
	ctx: QueryCtx,
	{ install, kit, version }: ShownKit,
	gone: ReadonlySet<string> = new Set()
): Promise<ClientItem[]> {
	if (kit.shelf === "taken_down") {
		return [];
	}
	const items: ClientItem[] = [];
	for (const item of await itemsShown(ctx, version, install)) {
		if (gone.has(item.itemKey) || itemTakenDown(kit, item.itemKey)) {
			continue;
		}
		items.push(
			(await contentAvailable(ctx, item))
				? clientItem(item)
				: { ...clientItem(item), unavailable: true as const }
		);
	}
	return items;
}

/**
 * A kit's "album" page (#1192), by the kit's id or by a share link's. A kit
 * that's switched off, unknown, not theirs to see, or whose link is closed
 * reads as `closed`, never as not-found, so a page can't tell the reasons
 * apart. A kit whose maker they blocked is closed too, but for their own copy
 * (`pastBlock`). With their copy installed, `installed` names each item's tool, which
 * an item passes on so finishing it marks that tool used. `link_only` is a kit
 * shared by link that Xolace hasn't checked (#1240), whole or in an item their
 * copy still has (`shownUnchecked`): someone else's, or their own while its link
 * is open.
 */
export const get = query({
	args: {
		kitId: v.optional(v.string()),
		now: queryNowArg,
		shareId: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		const { profile, user } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return closed;
		}
		const now = clientNow(args.now);
		const found =
			args.shareId === undefined
				? await kitById(ctx, args.kitId ?? "", profile._id)
				: await kitByLink(ctx, args.shareId, profile._id);
		const shown = await pastBlock(ctx, found, profile._id);
		if (!shown) {
			return closed;
		}
		const { install, kit, version } = shown;
		const isMaker = kit.makerUserId === profile._id;
		const makers = isMaker
			? await makersOwn(ctx, kit, { profile, user }, now)
			: {};
		const remix = await remixOf(ctx, kit);
		const unchecked = await shownUnchecked(ctx, shown, profile._id);
		const maker = await clientMaker(ctx, kit, version, {
			unchecked,
			viewerId: profile._id,
		});
		const makerBlock = await makerBlockFor(ctx, profile._id, kit, maker);
		const going = isMaker ? await howItsGoing(ctx, kit, profile._id) : null;
		const removed = install ? await removedItems(ctx, kit, install) : null;
		return {
			...(await remixable(ctx, shown, profile._id)),
			...(makerBlock ? { makerBlock } : {}),
			canShare: await mayShare(ctx, shown, {
				byLink: args.shareId !== undefined,
				isMaker,
			}),
			...(install
				? {
						installed: {
							installId: install._id,
							...(install.offersOff ? { offersOff: true as const } : {}),
							removed: removed?.canComeBack,
							tools: await installedTools(ctx, { install, kit, version }, now),
						},
					}
				: {}),
			isMaker,
			kind:
				makers.sharing || unchecked
					? ("link_only" as const)
					: ("shelf" as const),
			kit: {
				coverKey: version.coverKey,
				forWhen: version.forWhen,
				id: kit._id,
				items: await itemsDrawn(ctx, shown, removed?.gone),
				maker,
				name: version.name,
				needs: await clientNeeds(ctx, kit.needs),
				...(remix ? { remixOf: remix } : {}),
				version: version.number,
			},
			...makers,
			...(going ? { howItsGoing: going } : {}),
			...(maker.type === "xolacer"
				? await xolacerBehind(ctx, kit, profile._id)
				: {}),
		};
	},
	returns: v.union(
		v.object({ kind: v.literal("closed") }),
		v.object({ ...pageFields, kind: v.literal("shelf") }),
		v.object({ ...pageFields, kind: v.literal("link_only") })
	),
});
