import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import {
	filledPerson,
	kitToolOnChain,
	type MemoryAccess,
	personalMemoryOn,
} from "../memory/gate";
import { tokensOf, touchesCare, wordsOf } from "../memory/itemPolicy";
import { isKitTool, kitSourceOf } from "../memory/kitTools";
import { itemTakenDown, keptFromAi, linkOnlyTo } from "./links";
import type { InstallItem, KitItem } from "./validators";

/** A refusal the app reads by its code. */
export const refused = <C extends string>(code: C) => ({
	code,
	ok: false as const,
});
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

/** The version of a kit with this number. */
export const versionNumbered = (
	ctx: QueryCtx,
	kitId: Id<"kits">,
	number: number
) =>
	ctx.db
		.query("kit_versions")
		.withIndex("by_kit_and_number", (q) =>
			q.eq("kitId", kitId).eq("number", number)
		)
		.unique();

/** What an item of a kit was last called, by key: its maker may have dropped it since. */
export async function itemNamed(
	ctx: QueryCtx,
	kitId: Id<"kits">,
	itemKey: string
): Promise<string | undefined> {
	for await (const { items } of ctx.db
		.query("kit_versions")
		.withIndex("by_kit_and_number", (q) => q.eq("kitId", kitId))
		.order("desc")) {
		const item = items.find((i) => i.itemKey === itemKey);
		if (item) {
			return item.name;
		}
	}
}

/** The maker's item an entry holds: in the version it last took its words from. */
export async function makersItem(
	ctx: QueryCtx,
	kitId: Id<"kits">,
	entry: Pick<InstallItem, "itemKey" | "version">
): Promise<KitItem | null> {
	const version = await versionNumbered(ctx, kitId, entry.version);
	return version?.items.find((i) => i.itemKey === entry.itemKey) ?? null;
}

/**
 * An item as they hold it: in their own words once they edited it (#1243). For
 * them to read; what an AI or a lock screen may say is `sayableItem`.
 */
export async function inTheirWords(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	entry: InstallItem,
	item: KitItem
): Promise<KitItem> {
	const tool =
		entry.userEditedAt === undefined
			? null
			: (await kitToolOnChain(ctx, profileId, entry.toolId))?.tool;
	return tool
		? {
				...item,
				howToTell: tool.howToTell ?? "",
				name: tool.name ?? item.name,
				steps: tool.steps,
				whenToUse: tool.whenToUse,
			}
		: item;
}

/** The installed copy a kit tool is from, and its entry there; null once neither has it. */
export async function copyOfTool(
	ctx: QueryCtx,
	tool: Pick<Doc<"memory_items">, "_id" | "chainId" | "fromKit" | "source">
): Promise<{ entry: InstallItem; install: Doc<"kit_installs"> } | null> {
	const source = kitSourceOf(tool);
	const installId =
		source && ctx.db.normalizeId("kit_installs", source.installId);
	const install = installId && (await ctx.db.get("kit_installs", installId));
	const chain = tool.chainId ?? tool._id;
	const entry = install?.items.find((i) => i.toolId === chain);
	return install && entry ? { entry, install } : null;
}

/**
 * An item in the words an AI or a lock screen may use: theirs while personal
 * memory is on, the maker's while it's off.
 */
export async function sayableItem(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	entry: InstallItem,
	item: KitItem
): Promise<KitItem> {
	return (await personalMemoryOn(ctx, profileId))
		? await inTheirWords(ctx, profileId, entry, item)
		: item;
}

/**
 * One item of their installed copy, as they hold it (`inTheirWords`): null when
 * the copy isn't theirs, its kit is gone or taken down, or the item was removed
 * or taken down.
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
	/** The same item in its maker's words. */
	makers: KitItem;
} | null> {
	const install = await ctx.db.get("kit_installs", installId);
	if (!install || install.emotionalProfileId !== profileId) {
		return null;
	}
	const kit = await ctx.db.get("kits", install.kitId);
	const entry = install.items.find((i) => i.itemKey === itemKey);
	if (
		!(kit && KEPT_FOR_COPIES.has(kit.shelf) && entry) ||
		entry.removed ||
		itemTakenDown(kit, itemKey)
	) {
		return null;
	}
	const item = await makersItem(ctx, install.kitId, entry);
	return item
		? {
				entry,
				install,
				item: await inTheirWords(ctx, profileId, entry, item),
				makers: item,
			}
		: null;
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

/**
 * Whether what an entry of their copy says was never checked by Xolace: the
 * version they have, or the one its words are from, since one the maker dropped
 * stays as it was (#1245). Every mark asks here: Talk's, a page's, a card's
 * and a remix draft's (`remixedItems`).
 */
export async function entryUnchecked(
	ctx: QueryCtx,
	{
		install,
		kit,
		version,
	}: {
		install: Doc<"kit_installs">;
		kit: Doc<"kits">;
		version: Doc<"kit_versions">;
	},
	entry: InstallItem
): Promise<boolean> {
	return (await entryFrom(ctx, { kit, version }, entry)).some((from) =>
		linkOnlyTo(kit, from, install.emotionalProfileId)
	);
}

/** The version they have, and the one an entry's words are from when it's another. */
async function entryFrom(
	ctx: QueryCtx,
	{ kit, version }: { kit: Doc<"kits">; version: Doc<"kit_versions"> },
	entry: InstallItem
): Promise<Doc<"kit_versions">[]> {
	const wordsFrom =
		entry.version === version.number
			? null
			: await versionNumbered(ctx, kit._id, entry.version);
	return wordsFrom ? [version, wordsFrom] : [version];
}

/** Whether the model must not read an entry's words: `entryUnchecked`, or delisted (`keptFromAi`). */
export async function entryKeptFromAi(
	ctx: QueryCtx,
	held: {
		install: Doc<"kit_installs">;
		kit: Doc<"kits">;
		version: Doc<"kit_versions">;
	},
	entry: InstallItem
): Promise<boolean> {
	return (
		(await entryUnchecked(ctx, held, entry)) ||
		(await entryFrom(ctx, held, entry)).some((from) =>
			keptFromAi(held.kit, from, held.install.emotionalProfileId)
		)
	);
}

/**
 * Whether anything a viewer is shown of a kit was never checked: the version, or
 * on their own copy an item they still have (`entryUnchecked`). By a link the
 * page can show another version than their copy's, and then only that counts.
 */
export async function shownUnchecked(
	ctx: QueryCtx,
	{
		install,
		kit,
		version,
	}: {
		install: Doc<"kit_installs"> | null;
		kit: Doc<"kits">;
		version: Doc<"kit_versions">;
	},
	viewerId: Id<"emotional_profiles">
): Promise<boolean> {
	if (linkOnlyTo(kit, version, viewerId)) {
		return true;
	}
	if (install?.versionId !== version._id) {
		return false;
	}
	for (const entry of install.items) {
		if (
			!entry.removed &&
			(await entryUnchecked(ctx, { install, kit, version }, entry))
		) {
			return true;
		}
	}
	return false;
}

/**
 * The installed kit a kit tool came from (#1250), as Talk and a check-in's
 * sheet name it: the name of the version their copy took. Null for their own
 * tool, and for a copy gone, an item removed (or added back, whose old chain
 * the purge hasn't reached yet) or a kit or item taken down, which then isn't offered.
 * `aiSafe` unless the model must not read its words (`entryKeptFromAi`).
 */
export async function toolKit(
	ctx: QueryCtx,
	tool: Pick<
		Doc<"memory_items">,
		"_id" | "chainId" | "emotionalProfileId" | "fromKit" | "source"
	>
): Promise<{ aiSafe: boolean; name: string } | null> {
	const source = kitSourceOf(tool);
	const installId =
		source && ctx.db.normalizeId("kit_installs", source.installId);
	const install = installId
		? await ctx.db.get("kit_installs", installId)
		: null;
	if (!install || install.emotionalProfileId !== tool.emotionalProfileId) {
		return null;
	}
	const chain = tool.chainId ?? tool._id;
	const held = install.items.find(
		(entry) =>
			entry.itemKey === source?.itemKey &&
			entry.removed !== true &&
			entry.toolId === chain
	);
	if (!held) {
		return null;
	}
	const kit = await ctx.db.get("kits", install.kitId);
	const version = await ctx.db.get("kit_versions", install.versionId);
	if (
		!(kit && version && KEPT_FOR_COPIES.has(kit.shelf)) ||
		itemTakenDown(kit, held.itemKey)
	) {
		return null;
	}
	return {
		aiSafe: !(await entryKeptFromAi(ctx, { install, kit, version }, held)),
		name: version.name,
	};
}

/** A tool as a check-in or Talk shows it: a kit tool carries its kit's name. */
export interface ShownTool {
	/** From someone else's kit, never checked by Xolace (#1240) or delisted (#1247): not for the model. */
	keptFromAi?: true;
	kit?: string;
	tool: Doc<"memory_items">;
}

/**
 * A tool as a check-in or Talk may show it (#1250): their own as it is, a kit
 * tool with the name of the kit it came from, and null for a kit tool whose
 * copy is gone or whose kit was taken down, which isn't offered.
 */
export async function shownTool(
	ctx: QueryCtx,
	tool: Doc<"memory_items">
): Promise<ShownTool | null> {
	if (!isKitTool(tool)) {
		return { tool };
	}
	const from = await toolKit(ctx, tool);
	if (!from) {
		return null;
	}
	return {
		kit: from.name,
		...(from.aiSafe ? {} : { keptFromAi: true as const }),
		tool,
	};
}

/** `shownTool` for each, in order, leaving out those not offered. */
export async function shownTools(
	ctx: QueryCtx,
	tools: Doc<"memory_items">[]
): Promise<ShownTool[]> {
	const shown: ShownTool[] = [];
	for (const tool of tools) {
		const one = await shownTool(ctx, tool);
		if (one) {
			shown.push(one);
		}
	}
	return shown;
}

/**
 * A kit item's name as a lock screen or notification preview may show it
 * (#1189, ADR 0005): absent when it touches care (`touchesCare`, as
 * tool-anchored check-ins go), or shares a word with the kit's name or one of
 * its needs, which never reach a public surface.
 */
export async function sayableItemName(
	ctx: QueryCtx,
	name: string,
	kit: { name: string; needs: readonly string[] }
): Promise<string | undefined> {
	if (touchesCare([name])) {
		return;
	}
	const labels: string[] = [];
	for (const slug of kit.needs) {
		const need = await ctx.db
			.query("kit_needs")
			.withIndex("by_slug", (q) => q.eq("slug", slug))
			.first();
		labels.push(slug.replaceAll("-", " "), ...(need ? [need.label] : []));
	}
	// The kit's name or a need's label said whole, small words and all ("Here
	// and now sunset" in a kit called "Here and now"), gives the kit away.
	const spoken = ` ${tokensOf(name).join(" ")} `;
	if (
		[kit.name, ...labels].some((phrase) => {
			const said = tokensOf(phrase).join(" ");
			return said !== "" && spoken.includes(` ${said} `);
		})
	) {
		return;
	}
	const words = wordsOf(name);
	const kept = [kit.name, ...labels].join(" ");
	// A name of only small words ("Here and now") is matched on all of them,
	// so a kit named the same never reaches the lock screen.
	const [said, against] =
		words.size > 0
			? [words, wordsOf(kept)]
			: [new Set(tokensOf(name)), new Set(tokensOf(kept))];
	return [...said].some((w) => against.has(w)) ? undefined : name;
}
