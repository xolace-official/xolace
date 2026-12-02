/**
 * PROTOTYPE (wayfinder "The composer", #986). Throwaway: never merged.
 *
 * Three composers on the one full-screen route the Make tab's pill (and Kindling's
 * "Make one for this") pushes, switched from the floating pill in dev builds:
 *
 * A  Thread: ElevenLabs-style. Your pieces as cards above a glass composer pinned to
 *    the keyboard; the wait and playback happen in the thread.
 * B  One piece: a focused page. Generate turns the page into the wait, then into the
 *    piece itself (cover, scrubber, lyrics).
 * C  Sections: Xolace drafts a composition plan (sections, styles, lines) the maker
 *    edits; generate returns to Your pieces, where it's made and played.
 *
 * Everything is in memory. Generation is faked on timers: no ElevenLabs, no credits.
 */
import { useSyncExternalStore } from "react";
import { PIECES, type ProtoPiece } from "../fixtures";
import type { Plan } from "./plan";

export const VARIANTS = [
	{ key: "A", name: "Thread" },
	{ key: "B", name: "One piece" },
	{ key: "C", name: "Sections" },
] as const;
export type VariantKey = (typeof VARIANTS)[number]["key"];

/** What the next generate does, so every branch the map decided can be seen. */
export const SCENARIOS = [
	{ key: "ok", name: "Made" },
	{ key: "short", name: "Short on credits" },
	{ key: "names", name: "Refused: a name" },
	{ key: "content", name: "Refused: content" },
	{ key: "crisis", name: "Crisis words" },
	{ key: "failed", name: "Failed" },
	{ key: "busy", name: "Queued" },
] as const;
export type ScenarioKey = (typeof SCENARIOS)[number]["key"];

export type Length = 30 | 60 | 120 | 180;
export const LENGTHS: readonly Length[] = [30, 60, 120, 180];
export const CREDITS_PER_MINUTE = 100;
export const priceOf = (l: Length) => (l / 60) * CREDITS_PER_MINUTE;
export const lengthLabel = (l: Length) => (l === 30 ? "30 s" : `${l / 60} min`);

export type MakerPiece = ProtoPiece & {
	status: "waiting" | "making" | "ready" | "failed";
	durationSec: number;
	lyricsText?: string;
	/** What the maker asked for, kept so a failure can hand the words back. */
	asked?: Asked;
};

/** The composer as the maker left it on generate: their own fields, not what was sent. */
export type Asked = {
	description: string;
	lyricsOn: boolean;
	lyrics: string;
	length: Length;
	plan: Plan | null;
};

type State = {
	variant: VariantKey;
	scenario: ScenarioKey;
	pieces: MakerPiece[];
	/** A line Your pieces shows once, e.g. after a failure. */
	notice: string | null;
	/** Words a failed piece hands back to the composer, picked up once. */
	restore: Asked | null;
};

const seed: MakerPiece[] = PIECES.filter((p) => !p.making).map((p) => ({
	...p,
	durationSec: p.length === "2:30" ? 150 : p.length === "3:05" ? 185 : 240,
	lyricsText: p.lyrics ? SAMPLE_LYRICS() : undefined,
	status: "ready",
}));

let state: State = {
	notice: null,
	pieces: seed,
	restore: null,
	scenario: "ok",
	variant: "A",
};
const listeners = new Set<() => void>();
const emit = (next: Partial<State>) => {
	state = { ...state, ...next };
	for (const l of listeners) {
		l();
	}
};

export function useComposerState(): State {
	return useSyncExternalStore(
		(l) => {
			listeners.add(l);
			return () => listeners.delete(l);
		},
		() => state
	);
}

export function cycle<K extends string>(
	list: readonly { key: K }[],
	current: K,
	step: 1 | -1
): K {
	const i = list.findIndex((v) => v.key === current);
	const n = list.length;
	return list[(i + step + n) % n].key;
}
export const setVariant = (variant: VariantKey) => emit({ variant });
export const setScenario = (scenario: ScenarioKey) => emit({ scenario });
export const clearNotice = () => emit({ notice: null });

export const balanceFor = (s: ScenarioKey) => (s === "short" ? 70 : 420);

export type Draft = {
	description: string;
	lyricsOn: boolean;
	lyrics: string;
	length: Length;
	asked: Asked;
};

export type Outcome =
	| { kind: "started"; id: string }
	| { kind: "names"; suggestion: string }
	| { kind: "content" }
	| { kind: "crisis" };

const WAIT_MS = 2500;
const QUEUED_MS = 6000;
const MAKE_MS = 9000;
const TINTS: readonly (readonly [string, string])[] = [
	["browse-music", "accent"],
	["browse-audio", "browse-topics"],
	["accent", "browse-audio"],
];

/** Generate: the server's words check first (no hold), then the hold and the queue. */
export function generate(d: Draft): Outcome {
	const s = state.scenario;
	if (s === "names") {
		return {
			kind: "names",
			suggestion:
				"Slow, warm lo-fi with soft keys and brushed drums, like a late walk home.",
		};
	}
	if (s === "content") {
		return { kind: "content" };
	}
	if (s === "crisis") {
		return { kind: "crisis" };
	}
	const id = `new-${Date.now()}`;
	const piece: MakerPiece = {
		asked: d.asked,
		description: d.description,
		durationSec: d.length,
		id,
		length: "",
		lyrics: d.lyricsOn,
		lyricsText: d.lyricsOn ? d.lyrics || SAMPLE_LYRICS() : undefined,
		made: "Now",
		making: true,
		status: "waiting",
		title: "Your new piece",
		wash: TINTS[state.pieces.length % TINTS.length],
	};
	emit({ pieces: [piece, ...state.pieces] });
	const patch = (p: Partial<MakerPiece>) =>
		emit({
			pieces: state.pieces.map((x) => (x.id === id ? { ...x, ...p } : x)),
		});
	setTimeout(
		() => {
			patch({ status: "making" });
			setTimeout(() => {
				if (s === "failed") {
					emit({
						notice: "That one didn't come through. Your credits are back.",
					});
					patch({ making: false, status: "failed" });
					return;
				}
				const secs = d.length;
				patch({
					length: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`,
					making: false,
					status: "ready",
					title: titleFrom(d.description),
				});
			}, MAKE_MS);
		},
		s === "busy" ? QUEUED_MS : WAIT_MS
	);
	return { id, kind: "started" };
}

/** "Use these words": back into the composer, and the failed card leaves the thread. */
export const takeWordsBack = (id: string) => {
	const p = state.pieces.find((x) => x.id === id);
	emit({
		notice: null,
		pieces: state.pieces.filter((x) => x.id !== id),
		restore: p?.asked ?? null,
	});
};
export const removePiece = (id: string) =>
	emit({ notice: null, pieces: state.pieces.filter((x) => x.id !== id) });
export const restored = () => emit({ restore: null });

export const findPiece = (id: string | undefined) =>
	state.pieces.find((p) => p.id === id);

const SMALL = new Set([
	"a",
	"an",
	"and",
	"for",
	"in",
	"of",
	"on",
	"the",
	"to",
	"with",
]);
function titleFrom(description: string): string {
	const words = description
		.trim()
		.split(/\s+/)
		.slice(0, 4)
		.map((w) => w.replace(/[^\p{L}\p{N}']+$/u, ""));
	while (words.length > 1 && SMALL.has(words.at(-1)?.toLowerCase() ?? "")) {
		words.pop();
	}
	const t = words.join(" ");
	return t ? `${t[0].toUpperCase()}${t.slice(1)}` : "Untitled";
}

function SAMPLE_LYRICS(): string {
	return [
		"Left the light on in the hallway",
		"So the dark would have a door",
		"Every step a little softer",
		"Than the one I took before",
		"And I'm not where I was going",
		"But I'm further than I was",
		"Kept the light on, kept it burning",
		"Just because, just because",
	].join("\n");
}

export const KINDLING_DRAFT =
	"A slow, warm instrumental for a heavy evening: soft piano, low strings, nothing rushing.";
