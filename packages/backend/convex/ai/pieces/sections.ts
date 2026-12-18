/**
 * Section drafting (#1001): the parts of a piece (Intro, Verse, Chorus,
 * Outro…) and the styles for the whole of it, drafted for the Sections
 * sheet from the maker's description. Free like Draft for me, and the same
 * kind of call: a piece is a new artifact type, nothing it reads or writes
 * touches Understanding or Memory, and nothing is stored.
 *
 * Drafted by Xolace's model, not ElevenLabs' free `/plan`: the maker's words
 * reach ElevenLabs only once they tap generate, a draft can't spend the
 * `/plan` rate limit their pieces need, and the draft comes back in the
 * sheet's own shape (whole-piece styles, relative lengths, lines in the
 * maker's language) instead of ElevenLabs' chunks.
 *
 * Pure: prompt and parser. The call is `drafting.ts`.
 */
import {
	PIECE_LINE_MAX_CHARS,
	PIECE_LYRICS_MAX_CHARS,
	PIECE_SECTION_LINES_MAX,
	PIECE_SECTION_NAME_MAX_CHARS,
	PIECE_SECTION_STYLES_MAX,
	PIECE_SECTION_WEIGHT_MAX,
	PIECE_SECTIONS_MAX,
	PIECE_STYLES_MAX,
} from "../../lib/shared";
import { styleOk } from "../../pieces/sections";
import type { PieceSections } from "../../pieces/validators";
import { DRAFT_RULES, SECONDS_PER_LINE, tagged } from "./draft";

interface Prompt {
	system: string;
	user: string;
}

/** About one part every 25 s, and never fewer than two: 2 for 30 s, 7 for 3 min. */
const SECONDS_PER_PART = 25;
const FEWEST_PARTS = 2;

export interface SectionsAsk {
	description: string;
	lengthS: number;
	/** Lyrics the maker already wrote, laid into the parts as written. */
	lyrics?: string;
	/** Lyrics on: the sung parts get lines. */
	sung: boolean;
}

/** What the parts' lines are: none, the maker's laid in, or drafted to about `lines`. */
function wordsRule(ask: SectionsAsk, lines: number): string {
	if (!ask.sung) {
		return "It is an instrumental: give every part no lines.";
	}
	if (ask.lyrics) {
		return "The maker wrote lyrics, between <lyrics> and </lyrics>. Lay them into the sung parts exactly as written, line for line and in order, without changing, adding or dropping a word; parts their lyrics don't reach get no lines.";
	}
	return `Give each sung part its lines: original lyrics that fit the music, about ${lines} lines across the whole piece, short enough to sing. Intro and outro usually have no lines.`;
}

/** The parts and whole-piece styles for the music described, sized to its length. */
export function buildSectionsDraftPrompt(ask: SectionsAsk): Prompt {
	const parts = Math.max(
		FEWEST_PARTS,
		Math.min(PIECE_SECTIONS_MAX, Math.round(ask.lengthS / SECONDS_PER_PART))
	);
	const words = wordsRule(ask, Math.round(ask.lengthS / SECONDS_PER_LINE));
	const system = `You help someone on Xolace, a mental health app, shape a short piece of music that Xolace will make just for them. You'll get the music they described, between <description> and </description>${ask.sung && ask.lyrics ? ", and their lyrics, between <lyrics> and </lyrics>" : ""}.

Draft the piece's parts, in order: about ${parts}, each with a short name like Intro, Verse, Chorus, Bridge or Outro; a weight from 1 to ${PIECE_SECTION_WEIGHT_MAX} saying how long it is next to the others; and up to ${PIECE_SECTION_STYLES_MAX} styles of its own (instrumentation, energy, vocal delivery). Also draft up to ${PIECE_STYLES_MAX} styles for the whole piece: its genre, mood, tempo and main instruments. Styles are short phrases and always in English, whatever language the maker wrote in; describe the sound, never a person. ${words}

${DRAFT_RULES}

Return ONLY a JSON object, no preamble and no fences:
{"styles": ["<style>"], "sections": [{"name": "<name>", "weight": 1, "styles": ["<style>"], "lines": "<lines, one per line, or empty>"}]}`;
	const user =
		ask.sung && ask.lyrics
			? `${tagged("description", ask.description)}\n\n${tagged("lyrics", ask.lyrics)}`
			: tagged("description", ask.description);
	return { system, user };
}

/** Styles that are strings, English, trimmed, within length, once each, at most `max`. */
function stylesOf(value: unknown, max: number): string[] {
	if (!Array.isArray(value)) {
		return [];
	}
	const kept = value
		.filter((s): s is string => typeof s === "string")
		.map((s) => s.trim())
		.filter(styleOk);
	return [...new Set(kept)].slice(0, max);
}

/** A weight, whole and between 1 and the most; anything else is 1. */
function weightOf(value: unknown): number {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return 1;
	}
	return Math.min(PIECE_SECTION_WEIGHT_MAX, Math.max(1, Math.round(value)));
}

/** A part's lines within ElevenLabs' limits, or none. */
function linesOf(value: unknown): string | undefined {
	if (typeof value !== "string") {
		return;
	}
	const lines = value
		.replace(/\r\n/g, "\n")
		.split("\n")
		.map((l) => l.trim().slice(0, PIECE_LINE_MAX_CHARS))
		.filter(Boolean)
		.slice(0, PIECE_SECTION_LINES_MAX);
	return lines.length > 0 ? lines.join("\n") : undefined;
}

function objectIn(raw: string): Record<string, unknown> | null {
	const start = raw.indexOf("{");
	const end = raw.lastIndexOf("}");
	if (start < 0 || end <= start) {
		return null;
	}
	try {
		const parsed: unknown = JSON.parse(raw.slice(start, end + 1));
		return typeof parsed === "object" && parsed !== null
			? (parsed as Record<string, unknown>)
			: null;
	} catch {
		return null;
	}
}

/**
 * The draft in the model's reply, cut to the sheet's limits (and an
 * instrumental's lines dropped), or null if it didn't parse, has no named
 * parts, or its lines run past the lyrics limit: the sheet then stays as
 * it was.
 */
export function parseSectionsDraft(
	raw: string,
	sung: boolean
): PieceSections | null {
	const parsed = objectIn(raw);
	if (!(parsed && Array.isArray(parsed.sections))) {
		return null;
	}
	const sections = parsed.sections.flatMap((value: unknown) => {
		const s =
			typeof value === "object" && value !== null
				? (value as Record<string, unknown>)
				: {};
		const name =
			typeof s.name === "string"
				? s.name.trim().slice(0, PIECE_SECTION_NAME_MAX_CHARS)
				: "";
		if (!name) {
			return [];
		}
		const lines = sung ? linesOf(s.lines) : undefined;
		return [
			{
				...(lines && { lines }),
				name,
				styles: stylesOf(s.styles, PIECE_SECTION_STYLES_MAX),
				weight: weightOf(s.weight),
			},
		];
	});
	const kept = sections.slice(0, PIECE_SECTIONS_MAX);
	const sungChars = kept.reduce((n, s) => n + (s.lines?.length ?? 0), 0);
	if (kept.length === 0 || sungChars > PIECE_LYRICS_MAX_CHARS) {
		return null;
	}
	return { sections: kept, styles: stylesOf(parsed.styles, PIECE_STYLES_MAX) };
}
