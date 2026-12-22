import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { memoryAccess } from "../memory/gate";
import { contentAvailable } from "./content";
import {
	installedReachOut,
	installedReachOutValidator,
	installOf,
	KEPT_FOR_COPIES,
} from "./installItems";
import { linkedKit, linkOnlyTo, openLinkOf } from "./links";
import { neverShared } from "./neverShared";
import {
	type ClientItem,
	clientItem,
	clientNeeds,
	listedKit,
	ownKit,
} from "./read";
import { clientMaker, remixOf } from "./remix";
import { kitsEnabled } from "./switch";
import {
	clientItemValidator,
	clientMakerValidator,
	clientNeedValidator,
	type KitItem,
	remixOfValidator,
} from "./validators";

const closed = { kind: "closed" as const };

interface ShownKit {
	install: Doc<"kit_installs"> | null;
	kit: Doc<"kits">;
	version: Doc<"kit_versions">;
}

/**
 * The kit and version a page shows, by the kit's id: their own copy's version
 * when they have one (a delisting or withdrawal leaves copies alone), else the
 * live version of a kit on the shelf or one they made themselves.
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
	if (install && KEPT_FOR_COPIES.has(kit.shelf)) {
		const version = await ctx.db.get("kit_versions", install.versionId);
		return version ? { install, kit, version } : null;
	}
	const live =
		(await listedKit(ctx, kit)) ?? (await ownKit(ctx, kit, profileId));
	return live ? { ...live, install } : null;
}

/**
 * By a share link's id (#1240): the kit's current version, whichever version
 * their copy has, and nothing once the link is closed.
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
 * The items a page draws: the shown version's, except that on their installed
 * kit each item comes from the version its entry holds. An item added back
 * takes the kit's current version (#1236), so it can be ahead of its kit's.
 */
export async function itemsShown(
	ctx: QueryCtx,
	version: Doc<"kit_versions">,
	install: Doc<"kit_installs"> | null
): Promise<KitItem[]> {
	if (install?.versionId !== version._id) {
		return version.items;
	}
	const versions = new Map<number, Doc<"kit_versions"> | null>([
		[version.number, version],
	]);
	const items: KitItem[] = [];
	for (const item of version.items) {
		const held = install.items.find((e) => e.itemKey === item.itemKey)?.version;
		if (held !== undefined && !versions.has(held)) {
			versions.set(
				held,
				await ctx.db
					.query("kit_versions")
					.withIndex("by_kit_and_number", (q) =>
						q.eq("kitId", install.kitId).eq("number", held)
					)
					.unique()
			);
		}
		const ahead =
			held === undefined
				? undefined
				: versions.get(held)?.items.find((i) => i.itemKey === item.itemKey);
		items.push(ahead ?? item);
	}
	return items;
}

const installedToolValidator = v.object({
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
	install: Doc<"kit_installs">,
	now: number
) {
	const access = await memoryAccess(
		ctx,
		install.emotionalProfileId,
		"rememberScreen"
	);
	const tools: InstalledTool[] = [];
	for (const entry of install.items) {
		if (entry.removed) {
			continue;
		}
		const reachOut = await installedReachOut(ctx, access, entry, now);
		tools.push({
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

const pageFields = {
	/** They may send its link on (#1240): `kits.share.link` takes the same id. */
	canShare: v.boolean(),
	/** Their copy, when they've added the kit. */
	installed: v.optional(
		v.object({
			installId: v.id("kit_installs"),
			/** Items they removed from their copy, by key: each can be added back (#1236). */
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
	/** A kit of theirs no one else has ever had: removing it deletes it. */
	neverShared: v.optional(v.literal(true)),
	/** A kit of theirs, off the shelf, whose link is open: they can stop sharing. */
	sharing: v.optional(v.literal(true)),
};

/**
 * A kit's "album" page (#1192), by the kit's id or by a share link's. A kit
 * that's switched off, unknown, not theirs to see, or whose link is closed
 * reads as `closed`, never as not-found, so a page can't tell the reasons
 * apart. With their copy installed, `installed` names each item's tool, which
 * an item passes on so finishing it marks that tool used. `link_only` is a kit
 * shared by link that Xolace hasn't checked (#1240): someone else's, or their
 * own while its link is open.
 */
export const get = query({
	args: {
		kitId: v.optional(v.string()),
		now: queryNowArg,
		shareId: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return closed;
		}
		const shown =
			args.shareId === undefined
				? await kitById(ctx, args.kitId ?? "", profile._id)
				: await kitByLink(ctx, args.shareId, profile._id);
		if (!shown) {
			return closed;
		}
		const { install, kit, version } = shown;
		const isMaker = kit.makerUserId === profile._id;
		const sharing =
			isMaker &&
			kit.shelf === "none" &&
			(await openLinkOf(ctx, kit._id)) !== null;
		const remix = await remixOf(ctx, kit);
		const items: ClientItem[] = [];
		for (const item of await itemsShown(
			ctx,
			version,
			args.shareId === undefined ? install : null
		)) {
			items.push(
				(await contentAvailable(ctx, item))
					? clientItem(item)
					: { ...clientItem(item), unavailable: true as const }
			);
		}
		return {
			canShare:
				kit.shelf === "listed" ||
				(kit.shelf === "none" && (isMaker || args.shareId !== undefined)),
			...(install
				? {
						installed: {
							installId: install._id,
							removed: install.items
								.filter((entry) => entry.removed)
								.map((entry) => entry.itemKey),
							tools: await installedTools(ctx, install, clientNow(args.now)),
						},
					}
				: {}),
			isMaker,
			kind:
				sharing || linkOnlyTo(kit, profile._id)
					? ("link_only" as const)
					: ("shelf" as const),
			kit: {
				coverKey: version.coverKey,
				forWhen: version.forWhen,
				id: kit._id,
				items,
				maker: clientMaker(kit, profile._id),
				name: version.name,
				needs: await clientNeeds(ctx, kit.needs),
				...(remix ? { remixOf: remix } : {}),
				version: version.number,
			},
			...(isMaker && neverShared(kit) ? { neverShared: true as const } : {}),
			...(sharing ? { sharing: true as const } : {}),
		};
	},
	returns: v.union(
		v.object({ kind: v.literal("closed") }),
		v.object({ ...pageFields, kind: v.literal("shelf") }),
		v.object({ ...pageFields, kind: v.literal("link_only") })
	),
});
