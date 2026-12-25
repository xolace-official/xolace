import type { TimelineItem } from "../../item-text";

/** Someone to call, from a card. */
export interface CrisisLine {
	number: string;
	sub?: string;
	title: string;
}

/** A card from Xolace that only its reader sees. */
export type CardRow = { id: string } & (
	| { kind: "crisis_resources"; lines: CrisisLine[] }
	| { kind: "xolacer_crisis_guide" }
);

/** Undefined for a card this build doesn't know. */
export function cardRow({ card, itemId }: TimelineItem): CardRow | undefined {
	switch (card?.kind) {
		case "crisis_resources":
			return {
				id: itemId,
				kind: card.kind,
				// Only what a tap can call. Get help now has the rest, and the lines elsewhere.
				lines: card.resources
					.filter(({ type }) => type === "phone")
					.map(({ description, label, value }) => ({
						number: value,
						sub: description,
						title: label,
					})),
			};
		case "xolacer_crisis_guide":
			return { id: itemId, kind: card.kind };
		default:
			return;
	}
}
