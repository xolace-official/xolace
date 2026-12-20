import type { Doc } from "../_generated/dataModel";
import { isTold } from "./itemPolicy";
import { PROFILE_SECTIONS, type ProfileSection } from "./profileValidators";

export const PROFILE_TOKEN_CAP = 800;

export const estimateTokens = (text: string) =>
	Math.ceil(text.length / CHARS_PER_TOKEN);

const CHARS_PER_TOKEN = 4;

export const BLOCK_GAP_TOKENS = 1;

const SECOND_SIGHTING = 2;

export const mayCite = (
	item: Pick<Doc<"memory_items">, "origin" | "quote" | "sightings" | "status">
) => isTold(item) || item.sightings >= SECOND_SIGHTING;

export interface ShownLine {
	at: number;
	section: ProfileSection;
	text: string;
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
const dated = (at: number) => {
	const d = new Date(at);
	return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};

const lineText = (line: ShownLine) =>
	`- ${line.section === "lately" ? `(${dated(line.at)}) ` : ""}${line.told ? "" : GUESS}${line.text}`;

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

export function fitText(text: string, budget: number): string | null {
	if (estimateTokens(text) <= budget) {
		return text;
	}
	const head = text.slice(0, Math.max(0, budget * CHARS_PER_TOKEN));
	const end = Math.max(head.lastIndexOf(". "), head.lastIndexOf("\n"));
	const cut = (end > 0 ? head.slice(0, end + 1) : "").trim();
	return cut || null;
}
