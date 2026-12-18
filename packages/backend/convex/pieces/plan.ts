/**
 * A piece's composition plan (#997). Composing from a prompt and
 * `music_length_ms` came back short (100 s for a 2-minute piece), while a
 * plan's section durations are enforced on `music_v2_5`. So the provider
 * asks ElevenLabs for a plan (free), fits its sections to the length paid
 * for here, and composes from that.
 */
import { fitSectionMs } from "../lib/shared";

const SECTION_TAG = /^\s*(\[[^\]\n]+\])/;

/** What an instrumental's section says when the plan gave it no name. */
const NO_NAME = "[Instrumental]";
/** What a wordless section avoids: ElevenLabs sings only the maker's lines. */
export const NO_VOCALS = "vocals";

export interface PlanChunk {
	duration_ms: number;
	negative_styles?: string[];
	positive_styles: string[];
	text: string;
	[key: string]: unknown;
}

export interface Plan {
	chunks: PlanChunk[];
}

const isStrings = (value: unknown): value is string[] =>
	Array.isArray(value) && value.every((s) => typeof s === "string");

function isChunk(value: unknown): value is PlanChunk {
	if (typeof value !== "object" || value === null) {
		return false;
	}
	const c = value as Record<string, unknown>;
	return (
		typeof c.text === "string" &&
		typeof c.duration_ms === "number" &&
		c.duration_ms > 0 &&
		isStrings(c.positive_styles) &&
		(c.negative_styles === undefined || isStrings(c.negative_styles))
	);
}

/** An instrumental keeps a section's `[name]` only: no words to sing. */
function instrumentalChunk(chunk: PlanChunk): PlanChunk {
	const name = SECTION_TAG.exec(chunk.text)?.[1] ?? NO_NAME;
	const negative = chunk.negative_styles ?? [];
	return {
		...chunk,
		negative_styles: negative.includes(NO_VOCALS)
			? negative
			: [...negative, NO_VOCALS],
		text: name,
	};
}

/**
 * The plan ElevenLabs sent, with its sections fitted to `targetMs` and, for
 * an instrumental, its words taken out (`force_instrumental` can't go with a
 * plan). Undefined for anything that isn't a plan of text sections, or one
 * whose sections can't reach the length: the caller composes from the
 * prompt instead.
 */
export function fitPlan(
	value: unknown,
	targetMs: number,
	instrumental: boolean
): Plan | undefined {
	const chunks = (value as { chunks?: unknown } | null)?.chunks;
	if (!(Array.isArray(chunks) && chunks.length > 0 && chunks.every(isChunk))) {
		return;
	}
	const fitted = fitSectionMs(
		chunks.map((c) => c.duration_ms),
		targetMs
	);
	if (!fitted) {
		return;
	}
	return {
		chunks: chunks.map((c, i) => {
			const chunk = { ...c, duration_ms: fitted[i] };
			return instrumental ? instrumentalChunk(chunk) : chunk;
		}),
	};
}
