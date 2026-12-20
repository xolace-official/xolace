import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { type KitCard, kitCard } from "./read";
import { kitsEnabled } from "./switch";
import { kitCardValidator } from "./validators";

/** More installed kits than anyone keeps. */
const INSTALLS_READ = 100;

/**
 * Your kits, under You: the kits they've installed, newest first, each as the
 * card of the version they have. `null` when kits are switched off, so the
 * app hides the row. Made by you joins with #1238.
 */
export const list = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return null;
		}
		const installs = await ctx.db
			.query("kit_installs")
			.withIndex("by_emotionalProfileId_and_kitId", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.take(INSTALLS_READ);
		const installed: { installId: Id<"kit_installs">; kit: KitCard }[] = [];
		for (const install of installs.sort((a, b) => b.createdAt - a.createdAt)) {
			const kit = await ctx.db.get("kits", install.kitId);
			const version = await ctx.db.get("kit_versions", install.versionId);
			if (kit && version && kit.shelf !== "taken_down") {
				installed.push({
					installId: install._id,
					kit: await kitCard(ctx, kit, version),
				});
			}
		}
		return { installed };
	},
	returns: v.union(
		v.null(),
		v.object({
			installed: v.array(
				v.object({ installId: v.id("kit_installs"), kit: kitCardValidator })
			),
		})
	),
});
