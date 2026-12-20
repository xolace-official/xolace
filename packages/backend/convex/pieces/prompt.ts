import { PIECE_DESCRIPTION_MAX_CHARS, sectionSplits } from "../lib/shared";
import { fitPlan, NO_VOCALS, type Plan, type PlanChunk } from "./plan";
import type { PieceSections } from "./validators";

/** Always sent: the API still defaults to `music_v1`, removed 2027-01-31. */
export const PIECE_MODEL_ID = "music_v2_5";

const MS_PER_S = 1000;

export interface PieceAsk {
	description: string;
	lengthS: number;
	lyrics?: string;
	sections?: PieceSections;
}

const LAYERS = {
	instrumental: "Instrumental only, with no vocals.",
	lyrics: "Sung, with these lyrics exactly as written:",
} as const;

export const sectionsLyrics = (plan: PieceSections): string | undefined =>
	plan.sections
		.map((s) => s.lines?.trim() ?? "")
		.filter(Boolean)
		.join("\n\n") || undefined;

const sungLyrics = (ask: PieceAsk) =>
	ask.sections ? sectionsLyrics(ask.sections) : ask.lyrics?.trim() || undefined;

const label = (name: string) =>
	`[${
		name
			.replace(/[[\]\r\n]+/g, " ")
			.replace(/\s+/g, " ")
			.trim() || "Section"
	}]`;

function linesIn(lines: string, n: number): string[] {
	const all = lines.split("\n");
	const per = Math.ceil(all.length / n);
	return Array.from({ length: n }, (_, i) =>
		all.slice(i * per, (i + 1) * per).join("\n")
	);
}

function sectionsChunks(plan: PieceSections, lengthMs: number): PlanChunk[] {
	const weights = plan.sections.map((s) => s.weight);
	const total = weights.reduce((a, b) => a + b, 0);
	const splits = sectionSplits(weights, lengthMs);
	return plan.sections.flatMap((s, i) => {
		const n = splits[i];
		const lines = s.lines?.trim();
		const runs = lines ? linesIn(lines, n) : [];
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

function piecePrompt(ask: PieceAsk) {
	const lyrics = sungLyrics(ask);
	return [
		ask.description.trim(),
		lyrics ? `${LAYERS.lyrics}\n${lyrics}` : LAYERS.instrumental,
	].join("\n\n");
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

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
