/**
 * A piece's composition plan (#997). Composing from a prompt and
 * `music_length_ms` came back short (100 s for a 2-minute piece), while a
 * plan's section durations are enforced on `music_v2_5`. So the provider
 * asks ElevenLabs for a plan (free), fits its sections to the length paid
 * for here, and composes from that.
 */

/** ElevenLabs' bounds on one section of a plan. */
const MIN_SECTION_MS = 3000;
const MAX_SECTION_MS = 120_000;
/** What an instrumental's section says when the plan gave it no name. */
const NO_NAME = "[Instrumental]";
const NO_VOCALS = "vocals";

export type PlanChunk = {
	text: string;
	duration_ms: number;
	positive_styles: string[];
	negative_styles?: string[];
	[key: string]: unknown;
};

export type Plan = { chunks: PlanChunk[] };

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

const clamp = (ms: number) =>
	Math.min(MAX_SECTION_MS, Math.max(MIN_SECTION_MS, ms));

/**
 * Section lengths in the plan's proportions that add up to `targetMs`
 * exactly, each within ElevenLabs' bounds; undefined when they can't.
 */
function fitDurations(planned: number[], targetMs: number) {
	const sum = planned.reduce((a, b) => a + b, 0);
	const fitted = planned.map((ms) => clamp(Math.floor((ms * targetMs) / sum)));
	let left = targetMs - fitted.reduce((a, b) => a + b, 0);
	// From the last section back, each takes what it can of the difference.
	for (let i = fitted.length - 1; i >= 0 && left !== 0; i--) {
		const next = clamp(fitted[i] + left);
		left -= next - fitted[i];
		fitted[i] = next;
	}
	return left === 0 ? fitted : undefined;
}

/** An instrumental keeps a section's `[name]` only: no words to sing. */
function instrumentalChunk(chunk: PlanChunk): PlanChunk {
	const name = /^\s*(\[[^\]\n]+\])/.exec(chunk.text)?.[1] ?? NO_NAME;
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
	const fitted = fitDurations(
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
