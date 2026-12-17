import {
	PIECE_LINE_MAX_CHARS,
	PIECE_LYRICS_MAX_CHARS,
	PIECE_SECTION_LINES_MAX,
	PIECE_SECTION_WEIGHT_MAX,
	PIECE_SECTIONS_MAX,
	sectionMs,
} from "@xolace/backend/shared";
import { PIECES_COPY as C } from "../copy";
import { clock } from "../pieces-model";
import {
	lyricsToSend,
	type PlanSections,
	planLines,
	tidyLines,
	type Words,
} from "../words-model";

/** One part as the sheet edits it: a plan's part with a key that stays while it's renamed. */
export type SheetPart = PlanSections["sections"][number] & { key: string };

/** The plan the Sections sheet is shaping (#1001); the composer's only changes on ✓. */
export interface SheetPlan {
	sections: SheetPart[];
	styles: string[];
}

const MS_PER_S = 1000;

export const canAdd = (s: SheetPlan) => s.sections.length < PIECE_SECTIONS_MAX;
export const canDrop = (s: SheetPlan) => s.sections.length > 1;

/**
 * A plan, ready to edit. `draft` counts the drafts made on this sheet, so a
 * new draft's parts never take the keys of the parts it replaces.
 */
export const toSheet = (plan: PlanSections, draft = 0): SheetPlan => ({
	sections: plan.sections.map((p, i) => ({ ...p, key: `part-${draft}-${i}` })),
	styles: plan.styles,
});

/** What ✓ keeps: a part left without a name is a Section, blank lines are no lines. */
export const fromSheet = (sheet: SheetPlan): PlanSections => ({
	sections: sheet.sections.map(({ key: _, lines, name, ...part }) => ({
		...part,
		...(lines?.trim() && { lines }),
		name: name.trim() || C.sectionsSheet.unnamed,
	})),
	styles: sheet.styles,
});

/** One part changed, the others as they were. */
export const editPart = (
	sheet: SheetPlan,
	key: string,
	change: (p: SheetPart) => SheetPart
): SheetPlan => ({
	...sheet,
	sections: sheet.sections.map((p) => (p.key === key ? change(p) : p)),
});

export const rename = (sheet: SheetPlan, key: string, name: string) =>
	editPart(sheet, key, (p) => ({ ...p, name }));

/** A part's length next to the others, 1 to 4. */
export const reweigh = (sheet: SheetPlan, key: string, weight: number) =>
	editPart(sheet, key, (p) => ({
		...p,
		weight: Math.min(PIECE_SECTION_WEIGHT_MAX, Math.max(1, Math.round(weight))),
	}));

export const setLines = (sheet: SheetPlan, key: string, lines: string) =>
	editPart(sheet, key, (p) => ({ ...p, lines }));

/** A new part at the end, up to eight. */
export const addPart = (sheet: SheetPlan, key: string): SheetPlan =>
	canAdd(sheet)
		? {
				...sheet,
				sections: [
					...sheet.sections,
					{ key, name: C.sectionsSheet.unnamed, styles: [], weight: 1 },
				],
			}
		: sheet;

/** Takes a part away, never the last one. */
export const dropPart = (sheet: SheetPlan, key: string): SheetPlan =>
	canDrop(sheet)
		? { ...sheet, sections: sheet.sections.filter((p) => p.key !== key) }
		: sheet;

/** Each part's time in the length chosen, as the piece will be made (`0:15`). */
export function partTimes(sheet: SheetPlan, lengthS: number): string[] {
	const ms = sectionMs(
		sheet.sections.map((p) => p.weight),
		lengthS * MS_PER_S
	);
	return (ms ?? []).map((m) => clock(m / MS_PER_S));
}

/**
 * Why ✓ can't keep the plan yet, or null: a sung part's lines past what
 * ElevenLabs takes. An instrumental sends no lines, so nothing stops it.
 */
export function sheetProblem(sheet: SheetPlan, sung: boolean): string | null {
	if (!sung) {
		return null;
	}
	let chars = 0;
	for (const part of sheet.sections) {
		const lines = tidyLines(part.lines);
		const split = lines ? lines.split("\n") : [];
		if (split.length > PIECE_SECTION_LINES_MAX) {
			return C.sectionsSheet.tooManyLines(part.name);
		}
		if (split.some((l) => l.length > PIECE_LINE_MAX_CHARS)) {
			return C.sectionsSheet.lineTooLong(part.name);
		}
		chars += lines.length;
	}
	return chars > PIECE_LYRICS_MAX_CHARS ? C.sectionsSheet.tooMuch : null;
}

/**
 * The lines a draft lays in as written: the sheet's own once it holds a
 * plan, so Draft again never writes over them; the composer's lyrics
 * before that. None for an instrumental.
 */
export function linesToKeep(
	sheet: SheetPlan | null,
	words: Words
): string | undefined {
	if (!words.lyricsOn) {
		return;
	}
	if (!sheet) {
		return lyricsToSend(words);
	}
	return planLines(fromSheet(sheet)) || undefined;
}

/** What a sheet draft does with lines already written: lays them in, or writes new ones. */
export type LyricsChoice = "keep" | "new";

/**
 * The lyrics a sheet draft sends: none for "new", so the sung parts get
 * fresh lines; the lines to keep otherwise (`linesToKeep`).
 */
export const lyricsForDraft = (
	sheet: SheetPlan | null,
	words: Words,
	choice?: LyricsChoice
): string | undefined =>
	choice === "new" ? undefined : linesToKeep(sheet, words);

/**
 * What the sheet's draft buttons offer: with lines to keep (`linesToKeep`),
 * a menu of keeping them or writing new ones; otherwise nothing, and one
 * tap drafts as before.
 */
export const lyricsChoices = (
	sheet: SheetPlan | null,
	words: Words
): LyricsChoice[] => (linesToKeep(sheet, words) ? ["keep", "new"] : []);
