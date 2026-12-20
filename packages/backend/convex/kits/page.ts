import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { contentAvailable } from "./content";
import { installOf } from "./install";
import {
	type ClientItem,
	clientItem,
	clientMaker,
	clientNeeds,
	listedKit,
} from "./read";
import { kitsEnabled } from "./switch";
import {
	clientItemValidator,
	clientMakerValidator,
	clientNeedValidator,
} from "./validators";

const closed = { kind: "closed" as const };

/** Shelf states whose installed copies stay readable: a takedown purges them. */
const KEPT_FOR_COPIES = new Set<Doc<"kits">["shelf"]>([
	"listed",
	"delisted",
	"withdrawn",
]);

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
 * A kit's "album" page (#1192). A kit that's switched off, unknown, or not on
 * the shelf reads as `closed`, never as not-found, so a page can't tell the
 * reasons apart. With their copy installed, `installed` names each item's
 * tool, which an item passes on so finishing it marks that tool used. A
 * link-only kit, by its share id, joins with #1240.
 */
export const get = query({
	args: { kitId: v.string() },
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
		const items: ClientItem[] = [];
		for (const item of version.items) {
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
							tools: install.items
								.filter((i) => !i.removed)
								.map((i) => ({ itemKey: i.itemKey, toolId: i.toolId })),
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
					tools: v.array(
						v.object({ itemKey: v.string(), toolId: v.id("memory_items") })
					),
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
				version: v.number(),
			}),
		})
	),
});
