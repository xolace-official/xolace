import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { KIT_COVER_KEYS, KIT_LIMITS, KIT_TIMER_MINUTES } from "../lib/shared";
import { activeNeeds } from "./curation";
import { fitsLimit, fitWords } from "./itemWords";
import { sameOpens } from "./updates";
import type { KitItem, MadeItem } from "./validators";

/**
 * A kit's words as they're kept, whoever saves it: its maker (`./make.ts`) or an
 * admin entering a team or partner kit (`../admin/kitEntry.ts`).
 */

/** The item as it's kept (`fitWords`), by the key it's to have; null past a limit. */
function keptItem(item: MadeItem, itemKey: string): KitItem | null {
	const words = fitWords(item);
	const note = item.note?.trim();
	if (
		!(
			words &&
			fitsLimit(note ?? "", KIT_LIMITS.noteMaxChars, 0) &&
			actionFits(item)
		)
	) {
		return null;
	}
	const { note: _, toolId: __, ...rest } = item;
	return { ...rest, ...words, ...(note ? { note } : {}), itemKey };
}

/** The kit's own words and items as they're kept; null past a limit the app also holds. */
export function keptKit(
	kit: { coverKey: string; forWhen: string; items: MadeItem[]; name: string },
	keyOf: (item: MadeItem) => string
) {
	const name = kit.name.trim();
	const forWhen = kit.forWhen.trim();
	const items = kit.items
		.map((item) => keptItem(item, keyOf(item)))
		.filter((item) => item !== null);
	const fits =
		fitsLimit(name, KIT_LIMITS.nameMaxChars) &&
		fitsLimit(forWhen, KIT_LIMITS.forWhenMaxChars) &&
		KIT_COVER_KEYS.some((key) => key === kit.coverKey) &&
		items.length === kit.items.length &&
		items.length >= KIT_LIMITS.itemsMin &&
		items.length <= KIT_LIMITS.itemsMax;
	return fits ? { coverKey: kit.coverKey, forWhen, items, name } : null;
}

function actionFits(item: MadeItem): boolean {
	const action = item.kind === "plain" ? item.action : undefined;
	if (action?.kind === "timer") {
		return (
			Number.isInteger(action.minutes) &&
			action.minutes >= KIT_TIMER_MINUTES.min &&
			action.minutes <= KIT_TIMER_MINUTES.max
		);
	}
	return (
		action === undefined ||
		fitsLimit(action.slot.trim(), KIT_LIMITS.itemFieldMaxChars)
	);
}

export const newKey = (): string => crypto.randomUUID();

/**
 * The key each item of a remix is kept under: the one it has in the kit it came
 * from, each once, however it was changed since (`./takenWords.ts`, #1248), else
 * a new one. Every read of a key names its kit or copy too, so the two never mix.
 */
export function originKeys({
	install,
	version,
}: {
	install: Pick<Doc<"kit_installs">, "items">;
	version: Pick<Doc<"kit_versions">, "items">;
}): (item: MadeItem) => string {
	const theirs = new Set(
		[...install.items, ...version.items].map(({ itemKey }) => itemKey)
	);
	return ({ itemKey }) =>
		itemKey !== undefined && theirs.delete(itemKey) ? itemKey : newKey();
}

/**
 * The key each item of a new version is kept under: its own while it opens the
 * same thing as in the version before, each once, else a new one.
 */
export function stableKeys(
	before: ReadonlyMap<string, KitItem>
): (item: MadeItem) => string {
	const taken = new Set<string>();
	return (item) => {
		const was = item.itemKey ? before.get(item.itemKey) : undefined;
		if (was && !taken.has(was.itemKey) && sameOpens(was, item)) {
			taken.add(was.itemKey);
			return was.itemKey;
		}
		return newKey();
	};
}

/** One to three needs, each once, all shown by the team. */
export async function needsFit(
	ctx: QueryCtx,
	slugs: string[]
): Promise<boolean> {
	if (
		slugs.length < KIT_LIMITS.needsMin ||
		slugs.length > KIT_LIMITS.needsMax ||
		new Set(slugs).size !== slugs.length
	) {
		return false;
	}
	const known = new Set((await activeNeeds(ctx)).map((need) => need.slug));
	return slugs.every((slug) => known.has(slug));
}
