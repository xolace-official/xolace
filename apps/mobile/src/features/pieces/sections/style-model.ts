import {
	PIECE_SECTION_STYLES_MAX,
	PIECE_STYLE_MAX_CHARS,
	PIECE_STYLES_MAX,
} from "@xolace/backend/shared";
import { PIECES_COPY as C } from "../copy";
import { editPart, type SheetPlan } from "./sections-model";

/**
 * What a style is, behind the info icon (#1040): open or not, and the name
 * of the part it was asked on (null for the whole piece). `partName` stays
 * while the hint closes, so it reads the same going as it came.
 */
export type StyleHintState = { open: boolean; partName: string | null };

export const NO_HINT: StyleHintState = { open: false, partName: null };

/** Takes a style off the whole piece (`key` null) or off one part. */
export function dropStyle(
	sheet: SheetPlan,
	key: string | null,
	style: string
): SheetPlan {
	if (key === null) {
		return { ...sheet, styles: sheet.styles.filter((s) => s !== style) };
	}
	return editPart(sheet, key, (p) => ({
		...p,
		styles: p.styles.filter((s) => s !== style),
	}));
}

/** Why a style isn't added: the limits generate checks (`pieces/sections.ts` in the backend). */
export type StyleRefusal = "blank" | "full" | "long" | "english" | "duplicate";

/** Printable ASCII, as generate checks: ElevenLabs takes styles in English only. */
const ENGLISH = /^[\x20-\x7E]+$/;
const CURLED_SINGLE = /[‘’]/g;
const CURLED_DOUBLE = /[“”]/g;
const LONG_DASH = /[–—]/g;
const SPACES = /\s+/g;

/**
 * A style as it's kept: no spaces around it, one between its words, and
 * the quotes and dashes a phone's keyboard curls made plain, so English
 * typed on a phone still reads as English.
 */
const tidyStyle = (style: string) =>
	style
		.replace(CURLED_SINGLE, "'")
		.replace(CURLED_DOUBLE, '"')
		.replace(LONG_DASH, "-")
		.trim()
		.replace(SPACES, " ");

/** The styles on the whole piece (`key` null) or on one part. */
const stylesAt = (sheet: SheetPlan, key: string | null) =>
	key === null
		? sheet.styles
		: (sheet.sections.find((p) => p.key === key)?.styles ?? []);

/** Whether the whole piece (`key` null) or one part has room for another style. */
export const canAddStyle = (sheet: SheetPlan, key: string | null) =>
	stylesAt(sheet, key).length <
	(key === null ? PIECE_STYLES_MAX : PIECE_SECTION_STYLES_MAX);

/** Why this style can't go on the whole piece (`key` null) or on one part, or null. */
export function styleRefusal(
	sheet: SheetPlan,
	key: string | null,
	style: string
): StyleRefusal | null {
	const tidy = tidyStyle(style);
	if (!tidy) {
		return "blank";
	}
	if (!canAddStyle(sheet, key)) {
		return "full";
	}
	if (tidy.length > PIECE_STYLE_MAX_CHARS) {
		return "long";
	}
	if (!ENGLISH.test(tidy)) {
		return "english";
	}
	// Chips are keyed by their label, and a style said twice adds nothing.
	const same = tidy.toLowerCase();
	return stylesAt(sheet, key).some((s) => s.toLowerCase() === same)
		? "duplicate"
		: null;
}

/** What the sheet says about a style it didn't add; an empty field and a full row say it themselves. */
export function styleNotice(refusal: StyleRefusal): string | null {
	if (refusal === "long") {
		return C.sectionsSheet.styleTooLong(PIECE_STYLE_MAX_CHARS);
	}
	if (refusal === "english") {
		return C.sectionsSheet.styleEnglish;
	}
	return refusal === "duplicate" ? C.sectionsSheet.styleDuplicate : null;
}

/** Puts a style on the whole piece (`key` null) or on one part, after the ones there. */
export function addStyle(
	sheet: SheetPlan,
	key: string | null,
	style: string
): SheetPlan {
	if (styleRefusal(sheet, key, style)) {
		return sheet;
	}
	const tidy = tidyStyle(style);
	if (key === null) {
		return { ...sheet, styles: [...sheet.styles, tidy] };
	}
	return editPart(sheet, key, (p) => ({ ...p, styles: [...p.styles, tidy] }));
}

/**
 * ✓ with styles still in their fields, by where they were typed (null for
 * the whole piece): each is kept too, where return would have added it.
 */
export function addTyped(
	sheet: SheetPlan,
	typed: ReadonlyMap<string | null, string>
): SheetPlan {
	let kept = sheet;
	for (const [key, style] of typed) {
		kept = addStyle(kept, key, style);
	}
	return kept;
}
