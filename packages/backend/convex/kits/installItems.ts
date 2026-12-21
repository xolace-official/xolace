import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { filledPerson, type MemoryAccess } from "../memory/gate";
import type { InstallItem, KitItem } from "./validators";

export const closed = { code: "closed" as const, ok: false as const };
export const unavailable = { code: "unavailable" as const, ok: false as const };
export const done = { ok: true as const };

/**
 * What an item change answers: `closed` when kits are off or the copy or item
 * is gone, `unavailable` when the item can't take that change.
 */
export const itemChangeResult = v.union(
	v.object({ ok: v.literal(true) }),
	v.object({
		code: v.union(v.literal("closed"), v.literal("unavailable")),
		ok: v.literal(false),
	})
);

/**
 * Shelf states whose installed copies stay usable, link-only (`none`)
 * included: a takedown purges them.
 */
export const KEPT_FOR_COPIES = new Set<Doc<"kits">["shelf"]>([
	"none",
	"listed",
	"delisted",
	"withdrawn",
]);

/**
 * One item of their installed copy, with the words of the version it last
 * took: null when the copy isn't theirs, its kit is gone or taken down, or the
 * item was removed.
 */
export async function theirInstalledItem(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	installId: Id<"kit_installs">,
	itemKey: string
): Promise<{
	entry: InstallItem;
	install: Doc<"kit_installs">;
	item: KitItem;
} | null> {
	const install = await ctx.db.get("kit_installs", installId);
	if (!install || install.emotionalProfileId !== profileId) {
		return null;
	}
	const kit = await ctx.db.get("kits", install.kitId);
	const entry = install.items.find((i) => i.itemKey === itemKey);
	if (!(kit && KEPT_FOR_COPIES.has(kit.shelf) && entry) || entry.removed) {
		return null;
	}
	const version = await ctx.db
		.query("kit_versions")
		.withIndex("by_kit_and_number", (q) =>
			q.eq("kitId", install.kitId).eq("number", entry.version)
		)
		.unique();
	const item = version?.items.find((i) => i.itemKey === itemKey);
	return item ? { entry, install, item } : null;
}

/**
 * A reach out slot as their page draws it: the person it names, or "filled on
 * a device" with that install's random key (the contact never leaves the
 * phone; the key tells the phone that picked it the fill is still its own).
 * Absent when unfilled.
 */
export const installedReachOutValidator = v.union(
	v.object({ kind: v.literal("person"), name: v.string() }),
	v.object({ deviceKey: v.optional(v.string()), kind: v.literal("on_device") })
);

/** A device key as the app makes one: a random UUID, nothing else. */
const DEVICE_KEY =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isDeviceKey = (key: string) => DEVICE_KEY.test(key);

export async function installedReachOut(
	ctx: QueryCtx,
	access: MemoryAccess,
	entry: InstallItem,
	now: number
) {
	const fill = entry.reachOut;
	if (!fill) {
		return null;
	}
	if ("onDevice" in fill) {
		return {
			kind: "on_device" as const,
			...(fill.deviceKey ? { deviceKey: fill.deviceKey } : {}),
		};
	}
	const person = await filledPerson(ctx, access, fill.personItemId, now);
	return person ? { kind: "person" as const, name: person.text } : null;
}
