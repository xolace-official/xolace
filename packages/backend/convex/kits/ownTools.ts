import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { memoryAccess, ownToolOnChain } from "../memory/gate";
import { beingErased } from "../memory/items";
import { isKitTool } from "../memory/kitTools";
import { addKitTool } from "../memory/tools";
import { installOf, makersItem } from "./installItems";
import { purgeItemTool } from "./purge";
import type { InstallItem } from "./validators";

/**
 * A maker's kit items that stand for tools of their own (`own`, #1238), when
 * memory takes such a tool away or gives it back. Whatever hides or deletes own
 * items calls `ownToolsGone` with them once it has, so no item is left pointing
 * at nothing: forgetting, declining, an erased session or note, memory off.
 */

type Items = Pick<
	Doc<"memory_items">,
	"_id" | "chainId" | "fromKit" | "type"
>[];

const chainsOf = (items: Items) =>
	new Map(
		items
			.filter((item) => item.type === "tool" && !isKitTool(item))
			.flatMap((item) => {
				const chain = item.chainId ?? item._id;
				return [
					[item._id, chain],
					[chain, chain],
				] as const;
			})
	);

/**
 * Rewrites the entries `change` answers for, on their copies of the kits they
 * made: only a maker's copy has an item that stands for a tool of their own.
 */
async function changeEntries(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	change: (
		install: Doc<"kit_installs">,
		entry: InstallItem
	) => Promise<InstallItem | null>
): Promise<void> {
	for await (const kit of ctx.db
		.query("kits")
		.withIndex("by_maker", (q) => q.eq("makerUserId", profileId))) {
		const install = await installOf(ctx, profileId, kit._id);
		if (!install) {
			continue;
		}
		const items: InstallItem[] = [];
		let changed = false;
		for (const entry of install.items) {
			const next = await change(install, entry);
			items.push(next ?? entry);
			changed ||= next !== null;
		}
		if (changed) {
			await ctx.db.patch("kit_installs", install._id, { items });
		}
	}
}

/**
 * A maker removed their copy of a kit that stays (`uninstall`): the kit keeps
 * which items stood for tools of their own, for when they add it back.
 */
export async function keepMakerTools(
	ctx: MutationCtx,
	{ items, kitId }: Pick<Doc<"kit_installs">, "items" | "kitId">
): Promise<void> {
	const makerTools = items.flatMap(({ goneToolId, itemKey, own, toolId }) => {
		const theirs = own ? toolId : goneToolId;
		return theirs ? [{ itemKey, toolId: theirs }] : [];
	});
	await ctx.db.patch("kits", kitId, {
		makerTools: makerTools.length > 0 ? makerTools : undefined,
	});
}

/**
 * A maker with no copy put tools of theirs in the kit: it keeps those too, each
 * tool once, by the item in the kit that stands for it now.
 */
export async function addMakerTools(
	ctx: MutationCtx,
	{ _id, makerTools = [] }: Doc<"kits">,
	items: readonly { itemKey: string }[],
	added: ReadonlyMap<string, Id<"memory_items">>
): Promise<void> {
	const inKit = new Set(items.map((item) => item.itemKey));
	const again = new Set(added.values());
	const kept = makerTools.filter(
		(t) => inKit.has(t.itemKey) || !again.has(t.toolId)
	);
	const held = new Set(kept.map((t) => t.toolId));
	const fresh = [...added]
		.filter(([, toolId]) => !held.has(toolId))
		.map(([itemKey, toolId]) => ({ itemKey, toolId }));
	await ctx.db.patch("kits", _id, { makerTools: [...kept, ...fresh] });
}

/**
 * A maker adds their own kit back: by item key, the tools of theirs its items
 * stand for again (`own`), and those they no longer hold (`gone`), in case a
 * forget is undone.
 */
export async function takeMakerTools(
	ctx: MutationCtx,
	{ _id, makerTools }: Doc<"kits">,
	profileId: Id<"emotional_profiles">,
	now: number
) {
	const own = new Map<string, Id<"memory_items">>();
	const gone = new Map<string, Id<"memory_items">>();
	if (makerTools) {
		const access = await memoryAccess(ctx, profileId, "rememberScreen");
		for (const { itemKey, toolId } of makerTools) {
			const theirs = await ownToolOnChain(ctx, access, toolId, now);
			(theirs ? own : gone).set(itemKey, theirs ?? toolId);
		}
		await ctx.db.patch("kits", _id, { makerTools: undefined });
	}
	return { gone, own };
}

/** A data wipe and account deletion: no kit they made keeps a tool of theirs. */
export async function dropMakerTools(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<void> {
	for await (const kit of ctx.db
		.query("kits")
		.withIndex("by_maker", (q) => q.eq("makerUserId", profileId))) {
		if (kit.makerTools) {
			await ctx.db.patch("kits", kit._id, { makerTools: undefined });
		}
	}
}

/**
 * These items of theirs were just hidden or deleted. A kit item that stood for
 * one becomes a kit tool, from the kit's own words and with no history; it goes
 * on standing for the tool while an earlier version of it is left. A removed
 * item is settled when it's added back. Nothing while the person is being
 * erased: their installed kits go too. It writes the kit tool with kits switched
 * off as well: that keeps an item they already hold, and opens no way in.
 */
export async function ownToolsGone(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	gone: Items
): Promise<void> {
	const chains = chainsOf(gone);
	if (chains.size === 0 || (await beingErased(ctx, profileId))) {
		return;
	}
	const now = Date.now();
	const access = await memoryAccess(ctx, profileId, "rememberScreen");
	await changeEntries(ctx, profileId, async (install, entry) => {
		const chain = chains.get(entry.toolId);
		if (!(entry.own && chain) || entry.removed) {
			return null;
		}
		const left = await ownToolOnChain(ctx, access, chain, now);
		if (left) {
			return left === entry.toolId ? null : { ...entry, toolId: left };
		}
		const item = await makersItem(ctx, install.kitId, entry);
		if (!item) {
			return null;
		}
		const { own: _, ...rest } = entry;
		return {
			...rest,
			goneToolId: entry.toolId,
			toolId: await addKitTool(
				ctx,
				{ profileId },
				{
					installId: install._id,
					kitId: install.kitId,
					version: entry.version,
				},
				item
			),
		};
	});
}

/**
 * A forget undone: a kit item that stood for one of these tools stands for it
 * again, and the kit tool made in its place goes, so they have it once.
 */
export async function ownToolsBack(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	back: Items
): Promise<void> {
	const chains = chainsOf(back);
	if (chains.size === 0) {
		return;
	}
	const now = Date.now();
	const access = await memoryAccess(ctx, profileId, "rememberScreen");
	await changeEntries(ctx, profileId, async (install, entry) => {
		const { goneToolId, ...rest } = entry;
		const theirs =
			goneToolId && chains.has(goneToolId)
				? await ownToolOnChain(ctx, access, goneToolId, now)
				: null;
		if (!theirs) {
			return null;
		}
		// A removed item's kit tool is already going.
		if (!entry.removed) {
			await purgeItemTool(ctx, install, entry);
		}
		return { ...rest, own: true, toolId: theirs };
	});
}
