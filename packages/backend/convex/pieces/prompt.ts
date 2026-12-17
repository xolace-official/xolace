/**
 * The one prompt builder (#1000): what ElevenLabs is asked for, from
 * Xolace's fixed layers and the maker's words. The maker's words sit in one
 * layer only. Without a section plan that is the prompt: the description,
 * then the lyrics exactly as written, and ElevenLabs lays the lyrics out
 * when it plans. With the maker's section plan (#1001) it is the plan
 * itself: each part's label and lines in its chunk's text, its styles (and
 * the whole piece's, which Xolace drafted in English) in its style list,
 * and no prompt, since a plan can't go with one. Xolace's layers are the
 * framing around them and the no-vocals style a wordless part needs.
 * Pure, so it is tested on its own.
 */
import { PIECE_DESCRIPTION_MAX_CHARS, sectionSplits } from "../lib/shared";
import { fitPlan, NO_VOCALS, type Plan, type PlanChunk } from "./plan";
import type { PieceSections } from "./validators";

/** Always sent: the API still defaults to `music_v1`, removed 2027-01-31. */
export const PIECE_MODEL_ID = "music_v2_5";

const MS_PER_S = 1000;

/** What the maker asked for: their words and the length chosen. */
export interface PieceAsk {
	description: string;
	lengthS: number;
	/** Their lyrics, or none for an instrumental. */
	lyrics?: string;
	/**
	 * The maker's section plan (#1001): composed as it is, with the lyrics
	 * in its parts' lines, and ElevenLabs never asked to plan.
	 */
	sections?: PieceSections;
}

/** Xolace's fixed layers around the maker's words. */
const LAYERS = {
	instrumental: "Instrumental only, with no vocals.",
	lyrics: "Sung, with these lyrics exactly as written:",
} as const;

/** The lines sung across a section plan, part by part, or none. */
export const sectionsLyrics = (plan: PieceSections): string | undefined =>
	plan.sections
		.map((s) => s.lines?.trim() ?? "")
		.filter(Boolean)
		.join("\n\n") || undefined;

const sungLyrics = (ask: PieceAsk) =>
	ask.sections ? sectionsLyrics(ask.sections) : ask.lyrics?.trim() || undefined;

/** A part's name as the plan's `[Name]` label: nothing in it can close the label. */
const label = (name: string) =>
	`[${
		name
			.replace(/[[\]\r\n]+/g, " ")
			.replace(/\s+/g, " ")
			.trim() || "Section"
	}]`;

/** A part's lines in `n` runs, in order, as even as whole lines allow. */
function linesIn(lines: string, n: number): string[] {
	const all = lines.split("\n");
	const per = Math.ceil(all.length / n);
	return Array.from({ length: n }, (_, i) =>
		all.slice(i * per, (i + 1) * per).join("\n")
	);
}

/**
 * The maker's parts as ElevenLabs' chunks, in their shares of the length:
 * the label, then the part's lines. A part longer than ElevenLabs' 120 s
 * goes in several chunks (`sectionSplits`), each with its label and styles
 * and its lines shared out in order, so none of the maker's choices is
 * dropped. `fitPlan` fits them exactly.
 */
function sectionsChunks(plan: PieceSections, lengthMs: number): PlanChunk[] {
	const weights = plan.sections.map((s) => s.weight);
	const total = weights.reduce((a, b) => a + b, 0);
	const splits = sectionSplits(weights, lengthMs);
	return plan.sections.flatMap((s, i) => {
		const n = splits[i];
		const lines = s.lines?.trim();
		const runs = lines ? linesIn(lines, n) : [];
		// The whole piece's styles lead every part, so each keeps its tone.
		const styles = [...new Set([...plan.styles, ...s.styles])];
		return Array.from({ length: n }, (_, j) => {
			const run = runs[j];
			return {
				duration_ms: Math.max(1, Math.round((lengthMs * s.weight) / total / n)),
				negative_styles: run ? [] : [NO_VOCALS],
				positive_styles: styles,
				text: run ? `${label(s.name)}\n${run}` : label(s.name),
			};
		});
	});
}

/** The prompt: the maker's description, then the vocal layer (and their lyrics). */
function piecePrompt(ask: PieceAsk) {
	const lyrics = sungLyrics(ask);
	return [
		ask.description.trim(),
		lyrics ? `${LAYERS.lyrics}\n${lyrics}` : LAYERS.instrumental,
	].join("\n\n");
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

/**
 * Whether `line` is in `text` as whole words: "la" is in "la la la" and
 * not in "relaxing". An end of the line that isn't a letter or digit needs
 * no gap beside it.
 */
function holdsLine(text: string, line: string) {
	const needsGap = (edge: string, beside: string) =>
		WORD_CHAR.test(edge) && WORD_CHAR.test(beside);
	let at = text.indexOf(line);
	while (at !== -1) {
		const end = at + line.length;
		const inWord =
			needsGap(line[0], text[at - 1] ?? "") ||
			needsGap(line.at(-1) ?? "", text[end] ?? "");
		if (!inWord) {
			return true;
		}
		at = text.indexOf(line, at + 1);
	}
	return false;
}

/**
 * ElevenLabs' rewrite of a refused prompt (#999), as a description the
 * composer can take: the prompt it rewrote was the description, Xolace's
 * vocal layer and the lyrics, and Make adds the last two again, so both
 * come back out. None when a line of the maker's lyrics is still in what's
 * left (no layer to cut at), or it is empty or past the description's limit.
 */
export function suggestedDescription(
	suggestion: string,
	ask: PieceAsk
): string | undefined {
	const [beforeLyrics] = suggestion.split(LAYERS.lyrics);
	const described = beforeLyrics.replace(LAYERS.instrumental, "").trim();
	const lines = (sungLyrics(ask) ?? "")
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);
	if (
		!described ||
		described.length > PIECE_DESCRIPTION_MAX_CHARS ||
		lines.some((line) => holdsLine(described, line))
	) {
		return;
	}
	return described;
}

/** The body for ElevenLabs' plan (free, rate limited). */
export function planBody(ask: PieceAsk) {
	return {
		model_id: PIECE_MODEL_ID,
		music_length_ms: ask.lengthS * MS_PER_S,
		prompt: piecePrompt(ask),
	};
}

type ComposeBody = {
	model_id: string;
	with_timestamps: boolean;
} & (
	| { composition_plan: Plan; prompt?: never; music_length_ms?: never }
	| {
			composition_plan?: never;
			prompt: string;
			music_length_ms: number;
			force_instrumental: boolean;
	  }
);

/**
 * The body for detailed compose: the maker's section plan (#1001) or else
 * ElevenLabs' plan, fitted to the length paid for (an instrumental's words
 * taken out), or, when there's no plan or it can't be fitted, the prompt
 * with the length. A plan goes alone: it can't
 * go with a prompt, a length or `force_instrumental`. A song asks for its
 * word timestamps.
 */
export function composeBody(ask: PieceAsk, plan?: unknown): ComposeBody {
	const sung = sungLyrics(ask) !== undefined;
	const lengthMs = ask.lengthS * MS_PER_S;
	const asked = ask.sections
		? { chunks: sectionsChunks(ask.sections, lengthMs) }
		: plan;
	const fitted =
		asked === undefined ? undefined : fitPlan(asked, lengthMs, !sung);
	const shared = { model_id: PIECE_MODEL_ID, with_timestamps: sung };
	if (fitted) {
		return { ...shared, composition_plan: fitted };
	}
	return {
		...shared,
		force_instrumental: !sung,
		music_length_ms: lengthMs,
		prompt: piecePrompt(ask),
	};
}
