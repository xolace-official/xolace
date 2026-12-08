/**
 * A maker's section plan (#1001) as generate takes it: within the sheet's
 * limits (and so ElevenLabs'), styles in English, and every word of it
 * gathered for the words check. Pure. `pieces/prompt.ts` turns a plan into
 * what ElevenLabs is sent.
 */
import {
	PIECE_LINE_MAX_CHARS,
	PIECE_LYRICS_MAX_CHARS,
	PIECE_SECTION_LINES_MAX,
	PIECE_SECTION_NAME_MAX_CHARS,
	PIECE_SECTION_STYLES_MAX,
	PIECE_SECTION_WEIGHT_MAX,
	PIECE_SECTIONS_MAX,
	PIECE_STYLE_MAX_CHARS,
	PIECE_STYLES_MAX,
} from "../lib/shared";
import type { PieceSections } from "./validators";

/** Printable ASCII: ElevenLabs takes styles in English only. */
const ENGLISH = /^[\x20-\x7E]+$/;

/** A style generate takes: not blank, within length, in English. */
export const styleOk = (s: string) =>
	s.trim().length > 0 && s.length <= PIECE_STYLE_MAX_CHARS && ENGLISH.test(s);

const linesOk = (lines: string | undefined) => {
	const each = lines?.split("\n") ?? [];
	return (
		each.length <= PIECE_SECTION_LINES_MAX &&
		each.every((l) => l.length <= PIECE_LINE_MAX_CHARS)
	);
};

/**
 * Whether generate may take this plan: one to eight parts, each named,
 * weighted 1–4 in whole steps, with its styles and lines inside the limits,
 * and all its lines inside the lyrics limit. The sheet never builds
 * anything else, so a plan outside them was not built by the sheet.
 */
export function validSections(plan: PieceSections): boolean {
	const { sections, styles } = plan;
	const sung = sections.reduce((n, s) => n + (s.lines?.trim().length ?? 0), 0);
	return (
		sections.length > 0 &&
		sections.length <= PIECE_SECTIONS_MAX &&
		styles.length <= PIECE_STYLES_MAX &&
		styles.every(styleOk) &&
		sung <= PIECE_LYRICS_MAX_CHARS &&
		sections.every(
			(s) =>
				s.name.trim().length > 0 &&
				s.name.length <= PIECE_SECTION_NAME_MAX_CHARS &&
				Number.isInteger(s.weight) &&
				s.weight >= 1 &&
				s.weight <= PIECE_SECTION_WEIGHT_MAX &&
				s.styles.length <= PIECE_SECTION_STYLES_MAX &&
				s.styles.every(styleOk) &&
				linesOk(s.lines?.trim())
		)
	);
}

/**
 * Every word of a plan, for the words check beside the description: the
 * whole piece's styles, then each part's name, styles and lines. All of it
 * reaches ElevenLabs, and the names and lines are the maker's own.
 */
export const sectionsWords = (plan: PieceSections): string =>
	[
		plan.styles.join(", "),
		...plan.sections.map((s) =>
			[s.name, s.styles.join(", "), s.lines?.trim() ?? ""]
				.filter(Boolean)
				.join("\n")
		),
	]
		.filter(Boolean)
		.join("\n\n");
