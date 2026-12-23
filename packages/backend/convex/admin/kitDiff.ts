import { type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { clientItem, keepsLive } from "../kits/read";
import { sameAction, saysSame } from "../kits/updates";
import { clientItemValidator } from "../kits/validators";
import { needsOf } from "./enteredKit";
import { staffNeeds, staffNeedValidator } from "./kitView";

/**
 * What a new version of a shelf kit changes (#1245): item by item on the stable
 * `itemKey`, against the version that's live, so a reviewer reads what's new
 * instead of the whole kit again. Everything named here is the live version's;
 * the new one is drawn beside it. Absent means the same in both.
 */
export const kitDiffValidator = v.object({
	coverKey: v.optional(v.string()),
	forWhen: v.optional(v.string()),
	items: v.array(
		v.object({
			/** The timer, its minutes, or who to reach out to. */
			actionChanged: v.optional(v.literal(true)),
			change: v.union(
				v.literal("added"),
				v.literal("changed"),
				v.literal("removed")
			),
			itemKey: v.string(),
			reworded: v.optional(v.literal(true)),
			/** The item as it's live now; absent on one that's added. */
			was: v.optional(clientItemValidator),
		})
	),
	name: v.optional(v.string()),
	/** The kit's now, when the new version puts it under others (#1246). */
	needs: v.optional(v.array(staffNeedValidator)),
	/** The items both have come in another order. */
	reordered: v.optional(v.literal(true)),
	/** The live version's number. */
	since: v.number(),
});

type KitDiff = Infer<typeof kitDiffValidator>;

type Version = Doc<"kit_versions">;

function itemChanges(live: Version, next: Version): KitDiff["items"] {
	const was = new Map(live.items.map((item) => [item.itemKey, item]));
	const stays = new Set(next.items.map(({ itemKey }) => itemKey));
	const changes: KitDiff["items"] = [];
	for (const item of next.items) {
		const { itemKey } = item;
		const held = was.get(itemKey);
		if (!held) {
			changes.push({ change: "added", itemKey });
			continue;
		}
		const reworded = !saysSame(held, item);
		const actionChanged = !sameAction(held, item);
		if (reworded || actionChanged) {
			changes.push({
				...(actionChanged ? { actionChanged: true as const } : {}),
				change: "changed",
				itemKey,
				...(reworded ? { reworded: true as const } : {}),
				was: clientItem(held),
			});
		}
	}
	for (const item of live.items) {
		if (!stays.has(item.itemKey)) {
			changes.push({
				change: "removed",
				itemKey: item.itemKey,
				was: clientItem(item),
			});
		}
	}
	return changes;
}

/** The keys both versions have, in the order this one has them. */
const sharedOrder = (of: Version, other: Version): string => {
	const keys = new Set(other.items.map(({ itemKey }) => itemKey));
	return of.items
		.flatMap(({ itemKey }) => (keys.has(itemKey) ? [itemKey] : []))
		.join(" ");
};

/** Null unless `version` waits to replace one that's on the shelf, or was delisted. */
export async function kitDiff(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	version: Version
): Promise<KitDiff | null> {
	const live =
		keepsLive(kit) && kit.liveVersionId && kit.liveVersionId !== version._id
			? await ctx.db.get("kit_versions", kit.liveVersionId)
			: null;
	if (!live) {
		return null;
	}
	const { coverKey, forWhen, name } = live;
	const needs = await staffNeeds(ctx, kit.needs);
	const next = await staffNeeds(ctx, needsOf(kit, version));
	const sameNeeds =
		needs.map(({ slug }) => slug).join() ===
		next.map(({ slug }) => slug).join();
	return {
		...(coverKey === version.coverKey ? {} : { coverKey }),
		...(forWhen === version.forWhen ? {} : { forWhen }),
		items: itemChanges(live, version),
		...(name === version.name ? {} : { name }),
		...(sameNeeds ? {} : { needs }),
		...(sharedOrder(live, version) === sharedOrder(version, live)
			? {}
			: { reordered: true as const }),
		since: live.number,
	};
}
