import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { mutation, type QueryCtx } from "../_generated/server";
import { awardAchievement } from "../achievements/award";
import { requireAuth } from "../lib/auth";
import { memorySetting } from "../memory/gate";
import { addKitTool } from "../memory/tools";
import { captureKit, kitSourceOf } from "./analytics";
import { listedKit } from "./read";
import { kitsEnabled } from "./switch";
import { type InstallItem, installSourceValidator } from "./validators";

/** Their installed copy of a kit, if they have one: at most one per kit. */
export function installOf(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	kitId: Id<"kits">
) {
	return ctx.db
		.query("kit_installs")
		.withIndex("by_emotionalProfileId_and_kitId", (q) =>
			q.eq("emotionalProfileId", profileId).eq("kitId", kitId)
		)
		.first();
}

/**
 * Add a kit (#1190): one tap, all items. Each kit item becomes a confirmed
 * tool (`source: kit`), and the install record keeps which item became which
 * tool chain. Adding a kit they already have returns that copy (`existing`).
 * Refused with `closed` when kits are switched off or the kit isn't on the
 * shelf; a link-only kit by its share id joins with #1240.
 */
export const add = mutation({
	args: { kitId: v.string(), source: installSourceValidator },
	handler: async (ctx, { kitId, source }) => {
		const { profile } = await requireAuth(ctx);
		const closed = { code: "closed" as const, ok: false as const };
		if (!kitsEnabled()) {
			return closed;
		}
		const id = ctx.db.normalizeId("kits", kitId);
		const kit = id ? await ctx.db.get("kits", id) : null;
		const existing = kit ? await installOf(ctx, profile._id, kit._id) : null;
		if (existing) {
			return { existing: true, installId: existing._id, ok: true as const };
		}
		const listed = await listedKit(ctx, kit);
		if (!listed) {
			return closed;
		}
		const { version } = listed;
		const now = Date.now();
		const installId = await ctx.db.insert("kit_installs", {
			createdAt: now,
			emotionalProfileId: profile._id,
			items: [],
			kitId: listed.kit._id,
			source,
			version: version.number,
			versionId: version._id,
		});
		const access = {
			...(await memorySetting(ctx, profile._id)),
			profileId: profile._id,
		};
		const items: InstallItem[] = [];
		for (const item of version.items) {
			const toolId = await addKitTool(
				ctx,
				access,
				{ installId, kitId: listed.kit._id, version: version.number },
				item
			);
			items.push({ itemKey: item.itemKey, toolId, version: version.number });
		}
		await ctx.db.patch("kit_installs", installId, { items });
		await awardAchievement(ctx, profile._id, "first-kit", now);
		// The maker's own copy sends nothing (#1223).
		if (listed.kit.makerUserId !== profile._id) {
			await captureKit(ctx, "kit_installed", profile._id, {
				install_source: source,
				item_count: items.length,
				kit_source: kitSourceOf(listed.kit),
				maker_type: listed.kit.makerType,
			});
		}
		return { existing: false, installId, ok: true as const };
	},
	returns: v.union(
		v.object({
			existing: v.boolean(),
			installId: v.id("kit_installs"),
			ok: v.literal(true),
		}),
		v.object({ code: v.literal("closed"), ok: v.literal(false) })
	),
});
