import type { Closed } from "../../chat-model";
import { COPY } from "../../copy";
import type { TimelineItem } from "../../item-text";

type Resource = Extract<
	NonNullable<TimelineItem["card"]>,
	{ kind: "crisis_resources" }
>["resources"][number];

/** What a line's button opens: a call, or a text. */
export interface Reach {
	how: "call" | "text";
	number: string;
	/** What a text line asks for as the first message, such as HOME. */
	word?: string;
}

/** Someone to call or text, from a card. */
export interface CrisisLine {
	/** Undefined when this build can't tell the number from the words around it. */
	reach?: Reach;
	sub: string;
	title: string;
}

/** A number and nothing else, however it is spaced. */
const NUMBER = /^\+?[\d\s()-]*\d$/;
/** A text line's value is what to do: "Text HOME to 741741", or "Text 45645". */
const TEXT_TO = /^Text (?:(\w+) to )?(.+)$/;

function reachOf(how: Reach["how"], value: string): Reach | undefined {
	const [, word, number = ""] =
		how === "text"
			? (TEXT_TO.exec(value) ?? [])
			: [undefined, undefined, value];
	return NUMBER.test(number)
		? { how, number: number.replace(/[\s()]/g, ""), word }
		: undefined;
}

function lineOf({ description, label, type, value }: Resource): CrisisLine[] {
	if (type !== "phone" && type !== "text") {
		return [];
	}
	return [
		{
			reach: reachOf(type === "phone" ? "call" : "text", value),
			sub: description ? `${description} · ${value}` : value,
			title: label,
		},
	];
}

type Outcome = keyof typeof COPY.card.outcome;

/** A card from Xolace that only its reader sees. */
export type CardRow = { id: string } & (
	| { kind: "crisis_resources"; lines: CrisisLine[] }
	/** To whoever reported it. `canGoOn`: they can still report again, or block. */
	| { canGoOn: boolean; kind: "report_outcome"; outcome: Outcome }
	| { kind: "safety_tips" }
	/** `canGoOn`: they can still write here. */
	| { canGoOn: boolean; kind: "warning" }
	| { kind: "xolacer_crisis_guide" }
);

/**
 * Undefined for a card this build doesn't know. The server said what they can still do as it gave
 * the card, so `closed` says what has changed since. Whoever has blocked the other sees an end.
 */
export function cardRow(
	{ card, itemId }: TimelineItem,
	closed: Closed | undefined
): CardRow | undefined {
	switch (card?.kind) {
		case "crisis_resources":
			return {
				id: itemId,
				kind: card.kind,
				// Get help now has every other way to reach someone, and the lines elsewhere.
				lines: card.resources.flatMap(lineOf),
			};
		case "report_outcome":
			return Object.hasOwn(COPY.card.outcome, card.outcome)
				? {
						canGoOn: card.canGoOn && !closed?.ended,
						id: itemId,
						kind: card.kind,
						outcome: card.outcome,
					}
				: undefined;
		case "warning":
			return {
				canGoOn: card.canGoOn && !closed,
				id: itemId,
				kind: card.kind,
			};
		case "safety_tips":
		case "xolacer_crisis_guide":
			return { id: itemId, kind: card.kind };
		default:
			return;
	}
}
