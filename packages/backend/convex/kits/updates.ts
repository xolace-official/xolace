import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { kitToolOnChain } from "../memory/gate";
import { reviseKitTool, sameToolWords } from "../memory/items";
import { addKitTool } from "../memory/tools";
import { KEPT_FOR_COPIES, makersItem } from "./installItems";
import { versionForHolder, versionOnShelf } from "./links";
import { isBlocked } from "./makerBlocks";
import type { InstallItem, KitItem } from "./validators";

/**
 * Moving an installed kit to a newer version of the kit (#1243), item by item
 * on the stable `itemKey`. A person's copy moves when they say so, a maker's
 * own when they save (`./make.ts`); both merge here.
 */

/**
 * The newer version someone may take, or null. On the shelf it's the live one,
 * which Xolace reviewed, however they came by the kit (#1245); off it, only what
 * the very link they came by opens now (`versionForHolder`). So a version its
 * maker saved and hasn't sent, or that still waits for review, is never offered,
 * nor one older than theirs. The maker's own copy already moved. Nothing comes
 * from a maker they blocked (#1253).
 */
export async function newerVersion(
	ctx: QueryCtx,
	install: Doc<"kit_installs">,
	kit: Doc<"kits"> | null
): Promise<Doc<"kit_versions"> | null> {
	if (!kit || kit.makerUserId === install.emotionalProfileId) {
		return null;
	}
	const versionId = await versionOffered(ctx, install, kit);
	const version =
		!versionId || versionId === install.versionId
			? null
			: await ctx.db.get("kit_versions", versionId);
	return version &&
		version.number > install.version &&
		!(await isBlocked(ctx, install.emotionalProfileId, kit))
		? version
		: null;
}

async function versionOffered(
	ctx: QueryCtx,
	install: Doc<"kit_installs">,
	kit: Doc<"kits">
): Promise<Id<"kit_versions"> | undefined> {
	if (kit.shelf === "listed") {
		return versionOnShelf(kit);
	}
	return kit.shelf === "none"
		? await versionForHolder(ctx, install)
		: undefined;
}

/**
 * The version an item they removed comes back from (`restoreItem`): the kit's
 * current one, which for its maker is what they last saved, or on someone
 * else's link-only kit the one they may take. From a maker they blocked it's
 * the one they have, since a newer one is the maker's update (#1253).
 */
export async function restoredFrom(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	install: Doc<"kit_installs">
): Promise<Doc<"kit_versions"> | null> {
	if (await isBlocked(ctx, install.emotionalProfileId, kit)) {
		return await ctx.db.get("kit_versions", install.versionId);
	}
	const saved =
		kit.makerUserId === install.emotionalProfileId
			? kit.pendingVersionId
			: undefined;
	const byLink =
		kit.shelf === "none" && kit.makerUserId !== install.emotionalProfileId;
	const current = byLink
		? await versionForHolder(ctx, install)
		: (saved ?? kit.liveVersionId);
	return await ctx.db.get("kit_versions", current ?? install.versionId);
}

const actionOf = (item: KitItem) =>
	item.kind === "plain" ? item.action : undefined;

export function sameAction(a: KitItem, b: KitItem): boolean {
	const [one, other] = [actionOf(a), actionOf(b)];
	if (one?.kind === "timer" && other?.kind === "timer") {
		return one.minutes === other.minutes;
	}
	if (one?.kind === "reach_out" && other?.kind === "reach_out") {
		return one.slot === other.slot;
	}
	return one === undefined && other === undefined;
}

const slotOf = (item: KitItem) => {
	const action = actionOf(item);
	return action?.kind === "reach_out" ? action.slot : undefined;
};

/** Whether an item has the same words in two versions, its maker's note among them. */
export const saysSame = (a: KitItem, b: KitItem): boolean =>
	sameToolWords(a, b) && (a.note ?? "") === (b.note ?? "");

/** Whether every word of an item is the same in two versions, who to reach too. */
export const sameWords = (a: KitItem, b: KitItem): boolean =>
	saysSame(a, b) && slotOf(a) === slotOf(b);

/** Whether an item says and does the same in two versions, as anyone holding it sees. */
export const sameItem = (a: KitItem, b: KitItem): boolean =>
	saysSame(a, b) && sameAction(a, b);

type KitWords = Pick<
	Doc<"kit_versions">,
	"coverKey" | "forWhen" | "items" | "name"
>;

/** Whether two versions of a kit say and do the same, item for item, in order. */
export const sameKit = (a: KitWords, b: KitWords): boolean =>
	a.name === b.name &&
	a.forWhen === b.forWhen &&
	a.coverKey === b.coverKey &&
	a.items.length === b.items.length &&
	a.items.every((item, at) => {
		const other = b.items[at];
		return other?.itemKey === item.itemKey && sameItem(other, item);
	});

/** Whether two items open the same thing: else it's another item, with its own key. */
export const sameOpens = (
	a: Pick<KitItem, "kind"> & { contentKey?: string },
	b: Pick<KitItem, "kind"> & { contentKey?: string }
): boolean => a.kind === b.kind && a.contentKey === b.contentKey;

/**
 * What an item they edited takes all the same (`withFill`): the maker's words
 * don't replace theirs, but what the item does is the maker's. Its timer or slot
 * may be new, or gone with the minutes or person they set. Undefined when it
 * goes on doing what it does for them.
 */
export type TakenAction = "new" | "no_timer" | "no_reach_out";

function takenAction(
	entry: InstallItem,
	held: KitItem,
	item: KitItem
): TakenAction | undefined {
	const [was, now] = [actionOf(held)?.kind, actionOf(item)?.kind];
	const keepsMinutes = now === "timer" && entry.timerMinutes !== undefined;
	if (sameAction(held, item) || keepsMinutes) {
		return;
	}
	if (now) {
		return "new";
	}
	return was === "timer" ? "no_timer" : "no_reach_out";
}

/** What an update does to one item of their copy; one it leaves alone isn't here. */
export type ItemChange =
	| { entry: InstallItem; item: KitItem; kind: "changed" }
	| {
			entry: InstallItem;
			item: KitItem;
			kind: "edited";
			takes?: TakenAction;
	  }
	| { item: KitItem; kind: "new" }
	| { entry: InstallItem; item: KitItem; kind: "dropped" };

/** What the maker's newer `item` does to one they hold; null when it's the same. */
async function newWords(
	ctx: QueryCtx,
	install: Doc<"kit_installs">,
	entry: InstallItem,
	item: KitItem
): Promise<ItemChange | null> {
	const held = await makersItem(ctx, install.kitId, entry);
	if (held && sameItem(held, item)) {
		return null;
	}
	if (entry.userEditedAt === undefined) {
		return { entry, item, kind: "changed" };
	}
	const takes = held ? takenAction(entry, held, item) : undefined;
	return { entry, item, kind: "edited", takes };
}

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
		const change = await newWords(ctx, install, entry, item);
		if (change) {
			changes.push(change);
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
		/** Items that take the maker's words though they edited them. */
		makersFor: ReadonlySet<string>;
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
			entry.userEditedAt !== undefined && !makersFor.has(itemKey);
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
 * A maker's own copy moves to what they just saved, merged as a holder's is: an
 * item they put in their own words stays so unless they changed its words in the
 * kit too, and one they took out of the kit stays in their copy (#1190). Put
 * back from the same tool of theirs, it's in their copy once.
 */
export async function moveMakersCopy(
	ctx: MutationCtx,
	install: Doc<"kit_installs">,
	/** The version they edited, and the one that made. */
	{ next, saved }: { next: Doc<"kit_versions">; saved: Doc<"kit_versions"> },
	own: ReadonlyMap<string, Id<"memory_items">>
): Promise<void> {
	const before = new Map(saved.items.map((item) => [item.itemKey, item]));
	const reworded = next.items.filter((item) => {
		const was = before.get(item.itemKey);
		return was && !sameToolWords(was, item);
	});
	const inKit = new Set(next.items.map((item) => item.itemKey));
	const back = new Set(own.values());
	const items = install.items.filter(
		(e) => inKit.has(e.itemKey) || !(e.own && back.has(e.toolId))
	);
	await moveTo(ctx, { ...install, items }, next, {
		makersFor: new Set(reworded.map((item) => item.itemKey)),
		own,
	});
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
