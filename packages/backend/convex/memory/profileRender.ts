import type { Doc } from "../_generated/dataModel";
import { isTold } from "./itemPolicy";
import { PROFILE_SECTIONS, type ProfileSection } from "./profileValidators";

// =============================================================
// RENDERING THE MEMORY PROFILE (#1083): pure. What a reader carries into a
// turn, built from the lines the gate let through, never more than the cap.
// =============================================================

/**
 * The most a memory profile may cost a reader, in tokens, whatever it holds:
 * the lines, how to talk to them, their insights and what they set right.
 */
export const PROFILE_TOKEN_CAP = 800;

/**
 * Tokens a text costs, estimated: about four characters a token in English
 * prose, rounded up. No tokenizer runs in a query.
 */
export const estimateTokens = (text: string) =>
	Math.ceil(text.length / CHARS_PER_TOKEN);

/** About four characters a token in English prose. */
const CHARS_PER_TOKEN = 4;

/** What the blank line between two blocks of the memory profile costs. */
export const BLOCK_GAP_TOKENS = 1;

/** Sightings an inference needs before a memory profile line may rest on it. */
const SECOND_SIGHTING = 2;

/**
 * Whether a memory profile line may rest on an item: they said or confirmed
 * it, or Xolace inferred it and has seen it a second time since. One bad day
 * never defines them.
 */
export const mayCite = (
	item: Pick<Doc<"memory_items">, "origin" | "quote" | "sightings" | "status">
) => isTold(item) || item.sightings >= SECOND_SIGHTING;

/** A line as the gate lets a reader see it. */
export interface ShownLine {
	at: number;
	section: ProfileSection;
	text: string;
	/**
	 * Everything it rests on they said or confirmed. A line that rests on an
	 * inference is marked a guess: it steers, it is never voiced as theirs.
	 */
	told: boolean;
}

const HEADINGS: Record<ProfileSection, string> = {
	coming_up: "Coming up:",
	goals: "Goals:",
	helps: "What helps:",
	lately: "Lately:",
	people: "People:",
	talk: "How to talk to them:",
	weighs: "What weighs on them:",
};

const GUESS = "[guess] ";
const GUESS_NOTE =
	"Lines marked [guess] are Xolace's inference from what they said more than once: let them steer, never say them back as something they told you.";
const SIGNATURES_HEADING =
	"How their feelings tend to move, across their sessions:";

const MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
];
/** "3 Oct": when a `lately` line's evidence was last seen. */
const dated = (at: number) => {
	const d = new Date(at);
	return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};

const lineText = (line: ShownLine) =>
	`- ${line.section === "lately" ? `(${dated(line.at)}) ` : ""}${line.told ? "" : GUESS}${line.text}`;

/**
 * The memory profile as a reader carries it, within `budget` tokens (the cap
 * unless the caller keeps some back). Sections go in a fixed order, and a
 * line that would pass the budget is left out. Null when nothing is left.
 */
export function renderMemoryProfile(
	{
		calibration,
		lines,
		signatures = [],
	}: {
		calibration?: string;
		lines: ShownLine[];
		signatures?: string[];
	},
	budget = PROFILE_TOKEN_CAP
): string | null {
	const blocks: { heading: string; entries: string[] }[] = [];
	for (const section of PROFILE_SECTIONS) {
		const entries = [
			...(section === "talk" && calibration ? [`- ${calibration}`] : []),
			...lines
				.filter((l) => l.section === section)
				.sort((a, b) => b.at - a.at)
				.map(lineText),
		];
		blocks.push({ entries, heading: HEADINGS[section] });
	}
	blocks.push({
		entries: signatures.map((s) => `- ${s}`),
		heading: SIGNATURES_HEADING,
	});

	const guessed = lines.some((l) => !l.told);
	const out: string[] = [];
	// What the text costs so far: the note first, when a guess may be shown.
	let used = guessed ? estimateTokens(GUESS_NOTE) + 1 : 0;
	for (const { heading, entries } of blocks) {
		const kept: string[] = [];
		let cost = estimateTokens(heading) + 2;
		for (const entry of entries) {
			const more = estimateTokens(entry) + 1;
			if (used + cost + more <= budget) {
				kept.push(entry);
				cost += more;
			}
		}
		if (kept.length > 0) {
			out.push(`${heading}\n${kept.join("\n")}`);
			used += cost;
		}
	}
	if (out.length === 0) {
		return null;
	}
	const shownGuess = out.some((block) => block.includes(GUESS));
	return [...(shownGuess ? [GUESS_NOTE] : []), ...out].join("\n\n");
}

/**
 * A text cut to `budget` tokens at its last full sentence or line that fits:
 * the semantic profile, read while a user has no memory profile yet, held to
 * the same cap. Null when nothing fits.
 */
export function fitText(text: string, budget: number): string | null {
	if (estimateTokens(text) <= budget) {
		return text;
	}
	const head = text.slice(0, Math.max(0, budget * CHARS_PER_TOKEN));
	const end = Math.max(head.lastIndexOf(". "), head.lastIndexOf("\n"));
	const cut = (end > 0 ? head.slice(0, end + 1) : "").trim();
	return cut || null;
}
