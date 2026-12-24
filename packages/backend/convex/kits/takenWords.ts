import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { sameToolWords } from "../memory/items";
import { ancestorsOf } from "./ancestors";
import { holdsTakenDown, itemTakenDown } from "./links";
import type { KitItem } from "./validators";

/**
 * What a remix still has of a kit, or an item, that was taken down (#1248). An
 * item of a remix keeps the key it had in the kit it came from (`./make.ts`),
 * reworded or not, so what was taken down is found by key, through a remix of a
 * remix too; the same words under another key count as well. Whoever made the
 * remix keeps it, but it goes to no one else until those words are out.
 */

type Words = Pick<Doc<"kit_versions">, "forWhen" | "items" | "name">;

/** What was taken down of this kit, in every version's words; null when nothing was. */
async function takenDownOf(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<{ items: KitItem[]; lines: Words[] } | null> {
	const whole = kit.shelf === "taken_down";
	if (!(whole || kit.itemsTakenDown?.length)) {
		return null;
	}
	const versions = await ctx.db
		.query("kit_versions")
		.withIndex("by_kit_and_number", (q) => q.eq("kitId", kit._id))
		.collect();
	const items = versions.flatMap((version) => version.items);
	return whole
		? { items, lines: versions }
		: {
				items: items.filter(({ itemKey }) => itemTakenDown(kit, itemKey)),
				lines: [],
			};
}

const isOneOf = (items: readonly KitItem[], item: KitItem): boolean =>
	items.some(
		(taken) => taken.itemKey === item.itemKey || sameToolWords(taken, item)
	);

const plainly = (line: string) => line.trim().toLowerCase();

/** The items without the ones that were taken down of the kit they come from. */
export async function withoutTakenDown<T extends KitItem>(
	ctx: QueryCtx,
	from: Doc<"kits">,
	items: T[]
): Promise<T[]> {
	const taken = await takenDownOf(ctx, from);
	return taken ? items.filter((item) => !isOneOf(taken.items, item)) : items;
}

export interface TakenWords {
	/** Its "for when…" line is that of a kit that was taken down. */
	forWhen?: true;
	/** The names of the items, as this version has them. */
	items: string[];
	name?: true;
}

/** What this version has of a kit it was made from, however far back, that was taken down; null when nothing. */
export async function takenWordsIn(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	version: Words
): Promise<TakenWords | null> {
	const items = new Set<KitItem>();
	const lines: Words[] = [];
	for await (const from of ancestorsOf(ctx, kit)) {
		const taken = await takenDownOf(ctx, from);
		if (taken) {
			lines.push(...taken.lines);
			for (const item of version.items) {
				if (isOneOf(taken.items, item)) {
					items.add(item);
				}
			}
		}
	}
	const says = (key: "forWhen" | "name") =>
		lines.some((line) => plainly(line[key]) === plainly(version[key]));
	const [forWhen, name] = [says("forWhen"), says("name")];
	if (items.size === 0 && !forWhen && !name) {
		return null;
	}
	return {
		...(forWhen ? { forWhen } : {}),
		items: version.items.filter((item) => items.has(item)).map((i) => i.name),
		...(name ? { name } : {}),
	};
}

/**
 * The items of a remix, in any version of it, that are of a kit it was made from
 * and were taken down there, by key: the ones not taken down of the remix yet.
 */
export async function takenKeysIn(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<string[]> {
	const taken: KitItem[] = [];
	for await (const from of ancestorsOf(ctx, kit)) {
		taken.push(...((await takenDownOf(ctx, from))?.items ?? []));
	}
	if (taken.length === 0) {
		return [];
	}
	const keys = new Set<string>();
	for await (const { items } of ctx.db
		.query("kit_versions")
		.withIndex("by_kit_and_number", (q) => q.eq("kitId", kit._id))) {
		for (const item of items) {
			if (!itemTakenDown(kit, item.itemKey) && isOneOf(taken, item)) {
				keys.add(item.itemKey);
			}
		}
	}
	return [...keys];
}

/** Whether a version has anything that was taken down, of this kit or one it was made from: it goes to no one new. */
export const carriesTakenDown = async (
	ctx: QueryCtx,
	kit: Doc<"kits">,
	version: Words
): Promise<boolean> =>
	holdsTakenDown(kit, version) ||
	(await takenWordsIn(ctx, kit, version)) !== null;

/** Whether what others get of this kit has: its maker may not send it on. */
export async function liveCarriesTakenDown(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<boolean> {
	const live =
		kit.liveVersionId && (await ctx.db.get("kit_versions", kit.liveVersionId));
	return live ? await carriesTakenDown(ctx, kit, live) : false;
}
