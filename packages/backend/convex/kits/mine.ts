import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { type KitCard, kitCard } from "./read";
import { kitsEnabled } from "./switch";
import { kitCardValidator } from "./validators";

/** More installed kits than anyone keeps. */
const INSTALLS_SHOWN = 100;
/** Taken-down kits are skipped, so read a little past what's shown. */
const INSTALLS_READ = 200;

/**
 * Your kits, under You: the kits they've installed, newest first, each as the
 * card of the version they have. `null` when kits are switched off, so the
 * app hides the row. Made by you joins with #1238. `complete` says every
 * install of theirs was read, so the list leaves out only taken-down kits:
 * the app sweeps a kit's saved contacts only then (#1236).
 */
export const list = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return null;
		}
		const installed: { installId: Id<"kit_installs">; kit: KitCard }[] = [];
		const newestFirst = ctx.db
			.query("kit_installs")
			.withIndex("by_emotionalProfileId_and_createdAt", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.order("desc");
		let read = 0;
		let complete = true;
		for await (const install of newestFirst) {
			read += 1;
			if (installed.length === INSTALLS_SHOWN || read > INSTALLS_READ) {
				complete = false;
				break;
			}
			const kit = await ctx.db.get("kits", install.kitId);
			const version = await ctx.db.get("kit_versions", install.versionId);
			if (kit && version && kit.shelf !== "taken_down") {
				installed.push({
					installId: install._id,
					kit: await kitCard(ctx, kit, version),
				});
			}
		}
		return { complete, installed };
	},
	returns: v.union(
		v.null(),
		v.object({
			complete: v.optional(v.boolean()),
			installed: v.array(
				v.object({ installId: v.id("kit_installs"), kit: kitCardValidator })
			),
		})
	),
});

/**
 * Whether they hold any installed kit, switched off or not (#1236): Settings ›
 * Privacy says kits stay with personal memory off, and they do even while kits
 * are off, so this answers then too.
 */
export const holdsAny = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const any = await ctx.db
			.query("kit_installs")
			.withIndex("by_emotionalProfileId_and_createdAt", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.first();
		return any !== null;
	},
	returns: v.boolean(),
});
