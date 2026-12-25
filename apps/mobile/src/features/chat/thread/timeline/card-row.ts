import type { TimelineItem } from "../../item-text";

type Resource = Extract<
	NonNullable<TimelineItem["card"]>,
	{ kind: "crisis_resources" }
>["resources"][number];

/** Someone to call or text, from a card. */
export interface CrisisLine {
	how: "call" | "text";
	number: string;
	sub: string;
	title: string;
	/** What a text line asks for as the first message, such as HOME. */
	word?: string;
}

/** A text line's value is what to do: "Text HOME to 741741", or "Text 45645". */
const TEXT_TO = /^Text (?:(\S+) to )?([\d-]+)$/;

function lineOf({ description, label, type, value }: Resource): CrisisLine[] {
	const line = {
		sub: description ? `${description} · ${value}` : value,
		title: label,
	};
	if (type === "phone") {
		return [{ ...line, how: "call", number: value }];
	}
	if (type === "text") {
		const [, word, number = ""] = TEXT_TO.exec(value) ?? [];
		return [{ ...line, how: "text", number, word }];
	}
	return [];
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
				// Get help now has every other way to reach someone, and the lines elsewhere.
				lines: card.resources.flatMap(lineOf),
			};
		case "xolacer_crisis_guide":
			return { id: itemId, kind: card.kind };
		default:
			return;
	}
}
