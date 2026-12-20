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

export const styleOk = (s: string) =>
	s.trim().length > 0 && s.length <= PIECE_STYLE_MAX_CHARS && ENGLISH.test(s);

const linesOk = (lines: string | undefined) => {
	const each = lines?.split("\n") ?? [];
	return (
		each.length <= PIECE_SECTION_LINES_MAX &&
		each.every((l) => l.length <= PIECE_LINE_MAX_CHARS)
	);
};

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
