import { KIT_LIMITS } from "../lib/shared";

/** An item's own words, whoever writes them: the maker, or a person on their copy. */
export interface ItemWords {
	howToTell: string;
	name: string;
	steps: string[];
	whenToUse: string;
}

export const fitsLimit = (text: string, max: number, min = 1) =>
	text.length >= min && text.length <= max;

/** The words as they're kept: trimmed, empty steps gone; null past a limit (#1183). */
export function fitWords(item: ItemWords): ItemWords | null {
	const field = KIT_LIMITS.itemFieldMaxChars;
	const words = {
		howToTell: item.howToTell.trim(),
		name: item.name.trim(),
		steps: item.steps.map((s) => s.trim()).filter((s) => s !== ""),
		whenToUse: item.whenToUse.trim(),
	};
	const fit =
		fitsLimit(words.name, field) &&
		fitsLimit(words.whenToUse, field) &&
		fitsLimit(words.howToTell, field, 0) &&
		words.steps.length <= KIT_LIMITS.stepsMax &&
		words.steps.every((step) => fitsLimit(step, KIT_LIMITS.stepMaxChars));
	return fit ? words : null;
}
