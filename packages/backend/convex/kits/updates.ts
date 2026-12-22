import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { kitToolOnChain } from "../memory/gate";
import { reviseKitTool, sameToolWords } from "../memory/items";
import { addKitTool } from "../memory/tools";
import { KEPT_FOR_COPIES, makersItem } from "./installItems";
import { versionForHolder } from "./links";
import { purgeItemTool } from "./purge";
import type { InstallItem, KitItem } from "./validators";

/**
 * Moving an installed kit to a newer version of the kit (#1243), item by item
 * on the stable `itemKey`. A person's copy moves when they say so, a maker's
 * own when they save (`./make.ts`); both merge here.
 */

/**
 * The newer version someone may take, or null: only ever what the very link
 * they came by opens now (`versionForHolder`), so a version its maker saved and
 * hasn't sent is never offered, nor one older than theirs. Newer versions of a
 * shelf kit join with their review (#1245). The maker's own copy already moved.
 */
export async function newerVersion(
	ctx: QueryCtx,
	install: Doc<"kit_installs">,
	kit: Doc<"kits"> | null
): Promise<Doc<"kit_versions"> | null> {
	if (kit?.shelf !== "none" || kit.makerUserId === install.emotionalProfileId) {
		return null;
	}
	const versionId = await versionForHolder(ctx, install);
	const version =
		versionId === install.versionId
			? null
			: await ctx.db.get("kit_versions", versionId);
	return version && version.number > install.version ? version : null;
}

const actionOf = (item: KitItem) =>
	item.kind === "plain" ? item.action : undefined;

function sameAction(a: KitItem, b: KitItem): boolean {
	const [one, other] = [actionOf(a), actionOf(b)];
	if (one?.kind === "timer" && other?.kind === "timer") {
		return one.minutes === other.minutes;
	}
	if (one?.kind === "reach_out" && other?.kind === "reach_out") {
		return one.slot === other.slot;
	}
	return one === undefined && other === undefined;
}

/** Whether an item says and does the same in two versions, as anyone holding it sees. */
export const sameItem = (a: KitItem, b: KitItem): boolean =>
	sameToolWords(a, b) && (a.note ?? "") === (b.note ?? "") && sameAction(a, b);

/** Whether two items open the same thing: else it's another item, with its own key. */
export const sameOpens = (
	a: Pick<KitItem, "kind"> & { contentKey?: string },
	b: Pick<KitItem, "kind"> & { contentKey?: string }
): boolean => a.kind === b.kind && a.contentKey === b.contentKey;

/** What an update does to one item of their copy; one it leaves alone isn't here. */
export type ItemChange =
	| { entry: InstallItem; item: KitItem; kind: "changed" | "edited" }
	| { item: KitItem; kind: "new" }
	| { entry: InstallItem; item: KitItem; kind: "dropped" };

/**
 * What moving their copy to `next` changes, in the order its items come: the
 * maker's new words on an item (`edited` when the person has words of their own
 * on it), items their copy never had, then those the maker dropped since the
 * version they have. An item they removed stays removed, so it's no news, and
 * neither is one they added back from a version this new (`restoreItem`).
 */
export async function changesTo(
	ctx: QueryCtx,
	install: Doc<"kit_installs">,
	next: Doc<"kit_versions">
): Promise<ItemChange[]> {
	const entries = new Map(install.items.map((e) => [e.itemKey, e]));
	const changes: ItemChange[] = [];
	for (const item of next.items) {
		const entry = entries.get(item.itemKey);
		if (!entry) {
			changes.push({ item, kind: "new" });
			continue;
		}
		if (entry.removed || entry.version >= next.number) {
			continue;
		}
		const held = await makersItem(ctx, install.kitId, entry);
		if (!(held && sameItem(held, item))) {
			const kind = entry.userEditedAt === undefined ? "changed" : "edited";
			changes.push({ entry, item, kind });
		}
	}
	const had = await ctx.db.get("kit_versions", install.versionId);
	const stays = new Set(next.items.map((i) => i.itemKey));
	for (const { itemKey } of had?.items ?? []) {
		const entry = entries.get(itemKey);
		if (entry && !entry.removed && !stays.has(itemKey)) {
			const item = await makersItem(ctx, install.kitId, entry);
			if (item) {
				changes.push({ entry, item, kind: "dropped" });
			}
		}
	}
	return changes;
}

/** Their entry holding the maker's words from a version, their edit gone. */
export async function takeMakersWords(
	ctx: MutationCtx,
	install: Pick<Doc<"kit_installs">, "_id" | "emotionalProfileId" | "kitId">,
	{ userEditedAt: _, ...entry }: InstallItem,
	item: KitItem,
	version: number
): Promise<InstallItem> {
	// The maker's own tool keeps its words: they're the maker's, not the kit's.
	if (entry.own) {
		return entry;
	}
	const tool = await kitToolOnChain(
		ctx,
		install.emotionalProfileId,
		entry.toolId
	);
	if (tool) {
		await reviseKitTool(ctx, tool, item, version);
		return entry;
	}
	const toolId = await addKitTool(
		ctx,
		{ profileId: install.emotionalProfileId },
		{ installId: install._id, kitId: install.kitId, version },
		item
	);
	return { ...entry, toolId };
}

/** Their minutes and person, while the item still has a timer or a slot to hold them. */
function withFill(entry: InstallItem, item: KitItem): InstallItem {
	const { reachOut, timerMinutes, ...rest } = entry;
	const action = actionOf(item)?.kind;
	return {
		...rest,
		...(action === "timer" && timerMinutes !== undefined
			? { timerMinutes }
			: {}),
		...(action === "reach_out" && reachOut ? { reachOut } : {}),
	};
}

/**
 * Moves their copy to `next` (#1190). Every item takes the maker's words and
 * keeps what it earned, except one they edited, which stays theirs unless its
 * key is in `makersFor`. New items are added; one the maker dropped keeps its
 * entry, so it stays usable; one they removed stays removed. The rest of the
 * record (link, source, own tools) is untouched, and the kit's name, line and
 * cover are the new version's, being read from it.
 */
export async function moveTo(
	ctx: MutationCtx,
	install: Doc<"kit_installs">,
	next: Doc<"kit_versions">,
	{
		makersFor,
		own,
	}: {
		/** Items that take the maker's words though they edited them; "all" on a maker's save. */
		makersFor: ReadonlySet<string> | "all";
		/** On a maker's save: tools of their own that new items stand for, by item key. */
		own?: ReadonlyMap<string, Id<"memory_items">>;
	}
): Promise<void> {
	const entries = new Map(install.items.map((e) => [e.itemKey, e]));
	for (const item of next.items) {
		const { itemKey } = item;
		const entry = entries.get(itemKey);
		if (!entry) {
			const theirs = own?.get(itemKey);
			entries.set(itemKey, {
				itemKey,
				...(theirs ? { own: true as const } : {}),
				toolId:
					theirs ??
					(await addKitTool(
						ctx,
						{ profileId: install.emotionalProfileId },
						{
							installId: install._id,
							kitId: install.kitId,
							version: next.number,
						},
						item
					)),
				version: next.number,
			});
			continue;
		}
		if (entry.removed || entry.version > next.number) {
			continue;
		}
		const staysTheirs =
			entry.userEditedAt !== undefined &&
			makersFor !== "all" &&
			!makersFor.has(itemKey);
		const kept = staysTheirs
			? entry
			: await takeMakersWords(ctx, install, entry, item, next.number);
		entries.set(itemKey, { ...withFill(kept, item), version: next.number });
	}
	await ctx.db.patch("kit_installs", install._id, {
		items: [...entries.values()],
		version: next.number,
		versionId: next._id,
	});
}

/**
 * A maker's own copy moves to what they just saved, in their new words
 * throughout. What they took out of the kit leaves their copy with it, its kit
 * tool purged; a tool of their own it stood for stays theirs.
 */
export async function moveMakersCopy(
	ctx: MutationCtx,
	install: Doc<"kit_installs">,
	next: Doc<"kit_versions">,
	own: ReadonlyMap<string, Id<"memory_items">>
): Promise<void> {
	await moveTo(ctx, install, next, { makersFor: "all", own });
	const moved = await ctx.db.get("kit_installs", install._id);
	const inKit = new Set(next.items.map((item) => item.itemKey));
	const out = moved?.items.filter((e) => !inKit.has(e.itemKey)) ?? [];
	if (!moved || out.length === 0) {
		return;
	}
	await ctx.db.patch("kit_installs", moved._id, {
		items: moved.items.filter((entry) => inKit.has(entry.itemKey)),
	});
	for (const entry of out) {
		if (!(entry.own || entry.removed)) {
			await purgeItemTool(ctx, moved, entry);
		}
	}
}

/** A kit and copy an update or an item change may still touch: theirs, and not taken down. */
export async function theirCopy(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	installId: Id<"kit_installs">
): Promise<{ install: Doc<"kit_installs">; kit: Doc<"kits"> } | null> {
	const install = await ctx.db.get("kit_installs", installId);
	const kit =
		install?.emotionalProfileId === profileId
			? await ctx.db.get("kits", install.kitId)
			: null;
	return install && kit && KEPT_FOR_COPIES.has(kit.shelf)
		? { install, kit }
		: null;
}
