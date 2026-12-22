import { type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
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
import { type ClientItem, clientItem, clientNeeds, listedKit } from "./read";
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

/**
 * The kit and version a page shows: their own copy's version when they have
 * one (a delisting or withdrawal leaves copies alone), else the shelf's live
 * version.
 */
async function shownKit(
	ctx: QueryCtx,
	kit: Doc<"kits"> | null,
	install: Doc<"kit_installs"> | null
): Promise<{ kit: Doc<"kits">; version: Doc<"kit_versions"> } | null> {
	if (kit && install && KEPT_FOR_COPIES.has(kit.shelf)) {
		const version = await ctx.db.get("kit_versions", install.versionId);
		return version ? { kit, version } : null;
	}
	return await listedKit(ctx, kit);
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

/**
 * A kit's "album" page (#1192). A kit that's switched off, unknown, or not on
 * the shelf reads as `closed`, never as not-found, so a page can't tell the
 * reasons apart. With their copy installed, `installed` names each item's
 * tool, which an item passes on so finishing it marks that tool used. A
 * link-only kit, by its share id, joins with #1240.
 */
export const get = query({
	args: { kitId: v.string(), now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return closed;
		}
		const id = ctx.db.normalizeId("kits", args.kitId);
		const kit = id ? await ctx.db.get("kits", id) : null;
		const install = kit ? await installOf(ctx, profile._id, kit._id) : null;
		const shown = await shownKit(ctx, kit, install);
		if (!shown) {
			return closed;
		}
		const { version } = shown;
		const remix = await remixOf(ctx, shown.kit);
		const items: ClientItem[] = [];
		for (const item of await itemsShown(ctx, version, install)) {
			items.push(
				(await contentAvailable(ctx, item))
					? clientItem(item)
					: { ...clientItem(item), unavailable: true as const }
			);
		}
		return {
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
			isMaker: shown.kit.makerUserId === profile._id,
			kind: "shelf" as const,
			kit: {
				coverKey: version.coverKey,
				forWhen: version.forWhen,
				id: shown.kit._id,
				items,
				maker: clientMaker(shown.kit),
				name: version.name,
				needs: await clientNeeds(ctx, shown.kit.needs),
				...(remix ? { remixOf: remix } : {}),
				version: version.number,
			},
		};
	},
	returns: v.union(
		v.object({ kind: v.literal("closed") }),
		v.object({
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
			kind: v.literal("shelf"),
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
		})
	),
});
