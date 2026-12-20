import type { MemoryItemType } from "../../memory/itemValidators";
import {
	BUCKET_ENTRIES,
	LATELY_DAYS,
	LATELY_LINES,
	PROFILE_SECTIONS,
	type ProfileSection,
} from "../../memory/profileValidators";

interface ProfileItem {
	lastSeen: string;
	ref: string;
	sightings: number;
	text: string;
	told: boolean;
	type: MemoryItemType;
}

interface CurrentLine {
	cites: string[];
	section: ProfileSection;
	summary: boolean;
	text: string;
}

export interface ProfilePrompt {
	system: string;
	user: string;
}

const SYSTEM = `You keep the memory profile of one person who uses Xolace, a private app where they say how they feel. The profile is a short summary Xolace carries into every conversation with them. You write it only from the memory items you are given: each is one sentence about them, with a ref.

Sections:
- people: who is in their life, by relation and first name as given.
- weighs: what weighs on them.
- helps: what helps them.
- goals: what they are working towards.
- coming_up: something dated that is ahead of them.
- lately: what has been going on in the last ${LATELY_DAYS} days, at most ${LATELY_LINES} lines.
- talk: how they want to be spoken to (what to call them, what not to suggest).

Rules:
- Every line cites the refs of the items it rests on, at least one. Say nothing an item you cite does not say.
- Keep each line short, a few words to one plain sentence, in the third person.
- One item may support lines in two sections, but never say the same thing twice in one section.
- A bucket (people, weighs, helps, goals, coming_up) keeps at most ${BUCKET_ENTRIES} entries. When it would hold more, keep its newest ${BUCKET_ENTRIES - 1} and fold the older ones into one entry with "summary": true that cites every item it folds.
- Keep the current profile's wording where its items still hold, so it stays steady from one update to the next.
- An item marked guess is Xolace's inference, not something they said. Write it as a tentative observation, never as their words.
- Do not diagnose, use clinical words, or name a condition they did not name.
- Do not add advice, comfort or anything about Xolace.
- Leave a section out when no item belongs in it.

Reply with JSON only:
{"lines":[{"section":"people","text":"...","cites":["i1"],"summary":false}]}`;

export function buildProfilePrompt(input: {
	items: ProfileItem[];
	current: CurrentLine[];
	today: string;
}): ProfilePrompt {
	const items = input.items
		.map(
			(i) =>
				`${i.ref} | ${i.type} | ${i.told ? "told" : "guess"} | seen ${i.sightings}x | last ${i.lastSeen} | ${i.text}`
		)
		.join("\n");
	const current = input.current.length
		? input.current
				.map(
					(l) =>
						`${l.section}${l.summary ? " (summary)" : ""} [${l.cites.join(", ")}]: ${l.text}`
				)
				.join("\n")
		: "(none yet)";
	return {
		system: SYSTEM,
		user: `Today is ${input.today}.\n\nMemory items:\n${items}\n\nCurrent profile:\n${current}`,
	};
}

export interface ParsedLine {
	cites: string[];
	section: ProfileSection;
	summary: boolean;
	text: string;
}

const MAX_LINE_CHARS = 240;

const isSection = (value: unknown): value is ProfileSection =>
	typeof value === "string" &&
	(PROFILE_SECTIONS as readonly string[]).includes(value);

export function parseProfileReply(
	raw: string,
	refs: readonly string[]
): ParsedLine[] | null {
	const start = raw.indexOf("{");
	const end = raw.lastIndexOf("}");
	if (start === -1 || end <= start) {
		return null;
	}
	let lines: unknown;
	try {
		({ lines } = JSON.parse(raw.slice(start, end + 1)) as { lines?: unknown });
	} catch {
		return null;
	}
	if (!Array.isArray(lines)) {
		return null;
	}
	const known = new Set(refs);
	return lines.flatMap((entry): ParsedLine[] => {
		if (typeof entry !== "object" || entry === null) {
			return [];
		}
		const e = entry as Record<string, unknown>;
		const text = typeof e.text === "string" ? e.text.trim() : "";
		const cites = Array.isArray(e.cites) ? e.cites : [];
		if (
			!(text && isSection(e.section)) ||
			text.length > MAX_LINE_CHARS ||
			cites.length === 0 ||
			!cites.every((c) => typeof c === "string" && known.has(c))
		) {
			return [];
		}
		return [
			{
				cites: [...new Set(cites as string[])],
				section: e.section,
				summary: e.summary === true,
				text,
			},
		];
	});
}
