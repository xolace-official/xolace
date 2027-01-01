import { INTAKE_COPY } from "@/features/intake/v2/copy";
import {
	answered,
	type Card,
	type Chip,
	type FollowUp,
	type Heard,
	isOn,
} from "@/features/intake/v2/heard";

const COPY = INTAKE_COPY.cards;

interface Words {
	card: Card;
	heard: Heard;
	readAs: Heard;
	suggested: Heard;
}

const onIn = (heard: Heard, { chips }: Card): Chip[] =>
	chips.filter((chip) => isOn(heard, chip));

const standsAsRead = ({ card, heard, readAs }: Words): boolean => {
	const read = onIn(readAs, card);
	return read.length > 0 && read.every((chip) => isOn(heard, chip));
};

export const isMany = (card: Card): boolean => card.field === "weighingOn";

/** Flux's guesses stay marked until the person answers the card. */
export const isGuess = (words: Words, chip: Chip): boolean =>
	!answered(words.heard, words.card) && isOn(words.suggested, chip);

export function noteOf(words: Words): string {
	const { card, heard, suggested } = words;
	if (standsAsRead(words)) {
		return isMany(card) ? COPY.fromTopics : COPY.picked;
	}
	const guesses = answered(heard, card) ? 0 : onIn(suggested, card).length;
	if (guesses > 0) {
		return guesses === 1 ? COPY.guess : COPY.guesses;
	}
	return isMany(card) ? COPY.topics : "";
}

export const buttonOf = (words: Words): string => {
	if (isMany(words.card)) {
		return COPY.topicsButton[words.heard.weighingOn.length] ?? COPY.keep;
	}
	return standsAsRead(words) ? COPY.right : COPY.keep;
};

const LONG_QUESTION = 46;

/** Flux's own question when it is about this card, at a size that still leaves the answers room. */
export function headingOf(card: Card, followUp: FollowUp | null) {
	if (followUp?.field !== card.field) {
		return { text: card.question, variant: "prompt" } as const;
	}
	const { question } = followUp;
	return question.length > LONG_QUESTION
		? ({ text: question, variant: "headline" } as const)
		: ({ text: question, variant: "title" } as const);
}
