import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { isKitTool } from "../memory/kitTools";
import { markUsedBy } from "../memory/tools";
import {
	closed,
	done,
	itemChangeResult,
	sayableItem,
	sayableItemName,
	theirInstalledItem,
	unavailable,
} from "./installItems";
import { kitsEnabled } from "./switch";
import type { KitItem } from "./validators";

/**
 * Using a plain item of their installed copy (#1235): the timer screen's read,
 * and the marks a timer's end, a reach out or "I did it" leave on its tool.
 * Both go by their copy and item, never a bare tool id, so nothing reaches a
 * tool that isn't a kit item of theirs, and kits switched off close both.
 */

/**
 * A timer item as its screen runs it: their minutes, else the maker's. It
 * takes the install id as the route's text, so a link with a broken id reads
 * as closed rather than failing.
 */
export const timer = query({
	args: { installId: v.string(), itemKey: v.string() },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const installId = ctx.db.normalizeId("kit_installs", args.installId);
		if (!(kitsEnabled() && installId)) {
			return null;
		}
		const { itemKey } = args;
		const found = await theirInstalledItem(
			ctx,
			profile._id,
			installId,
			itemKey
		);
		if (!found) {
			return null;
		}
		const { entry, install, item, makers } = found;
		if (!(item.kind === "plain" && item.action?.kind === "timer")) {
			return null;
		}
		const kit = await ctx.db.get("kits", install.kitId);
		const version = await ctx.db.get("kit_versions", install.versionId);
		const sayable =
			kit && version
				? await sayableItemName(
						ctx,
						(await sayableItem(ctx, profile._id, entry, makers)).name,
						{ name: version.name, needs: kit.needs }
					)
				: undefined;
		return {
			minutes: entry.timerMinutes ?? item.action.minutes,
			name: item.name,
			...(sayable ? { sayable } : {}),
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			minutes: v.number(),
			name: v.string(),
			/**
			 * The item's name as its end notice may show it on a lock screen
			 * (#1250), the maker's own while personal memory is off: absent when it touches care or shares a word with the
			 * kit's name or needs, and the notice then names nothing.
			 */
			sayable: v.optional(v.string()),
		})
	),
});

const itemUsedSignal = v.union(
	v.literal("timer_done"),
	v.literal("reached_out"),
	v.literal("did_it")
);

/** The signal fits the item: a timer ends, a reach out slot reaches, any plain item is done. */
function signalFits(item: KitItem, signal: typeof itemUsedSignal.type) {
	if (item.kind !== "plain") {
		return signal === "did_it";
	}
	if (signal === "timer_done") {
		return item.action?.kind === "timer";
	}
	if (signal === "reached_out") {
		return item.action?.kind === "reach_out";
	}
	return true;
}

/**
 * Marks a kit item's tool used. `closed` when kits are off or the copy or
 * item isn't theirs; `unavailable` when the signal doesn't fit the item. It
 * answers ok but marks nothing with personal memory off (as
 * `memory.tools.markUsed` does), or when the entry's tool isn't the kind it
 * says: the maker's own (`own`), else a kit tool.
 */
export const markUsed = mutation({
	args: {
		installId: v.id("kit_installs"),
		itemKey: v.string(),
		signal: itemUsedSignal,
	},
	handler: async (ctx, { installId, itemKey, signal }) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return closed;
		}
		const found = await theirInstalledItem(
			ctx,
			profile._id,
			installId,
			itemKey
		);
		if (!found) {
			return closed;
		}
		if (!signalFits(found.item, signal)) {
			return unavailable;
		}
		const own = found.entry.own === true;
		await markUsedBy(
			ctx,
			profile._id,
			found.entry.toolId,
			signal,
			(tool) => isKitTool(tool) !== own
		);
		return done;
	},
	returns: itemChangeResult,
});
