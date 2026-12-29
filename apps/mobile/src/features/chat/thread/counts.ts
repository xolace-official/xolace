import { COPY } from "../copy";
import type { TimelineItem } from "../item-text";

/** How many reacted to an announcement, and with what: the most used, and the others together. */
export type Counts = NonNullable<TimelineItem["counts"]>;

/** How many emoji are shown at the most, mine always among them, as on the server. */
const SHOWN = 10;

const NONE: Counts = { others: 0, shown: [] };

/** The same with my one reaction as this, or taken off with null. Counted once, asked again too. */
export function countsWith(
	before: Counts | undefined,
	emoji: string | null
): Counts {
	const counts = before ?? NONE;
	if ((counts.shown.find((one) => one.mine)?.emoji ?? null) === emoji) {
		return counts;
	}
	const rest = counts.shown
		.map((one) =>
			one.mine ? { ...one, count: one.count - 1, mine: false } : one
		)
		.filter(({ count }) => count > 0);
	if (emoji === null) {
		return { ...counts, shown: rest };
	}
	if (rest.some((one) => one.emoji === emoji)) {
		return {
			...counts,
			shown: rest.map((one) =>
				one.emoji === emoji ? { ...one, count: one.count + 1, mine: true } : one
			),
		};
	}
	const others = rest.slice(SHOWN - 1);
	return {
		others: others.reduce((sum, { count }) => sum + count, counts.others),
		shown: [...rest.slice(0, SHOWN - 1), { count: 1, emoji, mine: true }],
	};
}

const UNITS = [
	[1_000_000, "M"],
	[1000, "K"],
] as const;

/** 1,204 as 1.2K. Cut, not rounded up, so that it never says more than there are. */
export function shortCount(count: number): string {
	const [size, letter] = UNITS.find(([least]) => count >= least) ?? [];
	if (!size) {
		return String(count);
	}
	const tenths = Math.floor((count * 10) / size);
	return `${tenths < 1000 ? tenths / 10 : Math.floor(tenths / 10)}${letter}`;
}

/** To a screen reader, whole. Nothing when nobody reacted. */
export function spokenCounts({ others, shown }: Counts = NONE): string[] {
	const each = shown.map(
		({ count, emoji }) => `${emoji} ${count.toLocaleString()}`
	);
	const all = others > 0 ? [...each, COPY.announcements.others(others)] : each;
	const mine = shown.find((one) => one.mine)?.emoji;
	return [
		...(all.length > 0 ? [COPY.announcements.reactions(all.join(", "))] : []),
		...(mine ? [COPY.reacted(null, mine)] : []),
	];
}
