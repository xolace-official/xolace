// PROTOTYPE (#986): the composition plan the sections sheet edits. Xolace drafts it for
// free from the description; the maker changes any part. Held in memory. Throwaway.
import { useSyncExternalStore } from "react";

export type Section = {
	id: string;
	name: string;
	weight: number;
	styles: string[];
	lines: string;
};
export type Plan = { styles: string[]; sections: Section[] };

let plan: Plan | null = null;
const listeners = new Set<() => void>();

export const setPlan = (next: Plan | null) => {
	plan = next;
	for (const l of listeners) {
		l();
	}
};
export const getPlan = () => plan;
export const usePlan = () =>
	useSyncExternalStore(
		(l) => {
			listeners.add(l);
			return () => listeners.delete(l);
		},
		() => plan
	);

let n = 0;
const id = () => {
	n += 1;
	return `s${n}`;
};

export const draftPlan = (lyrics: boolean): Plan => ({
	sections: [
		{
			id: id(),
			lines: "",
			name: "Intro",
			styles: ["soft piano", "room tone"],
			weight: 1,
		},
		{
			id: id(),
			lines: lyrics
				? "Morning finds the window first\nLight comes in before I do"
				: "",
			name: "Verse",
			styles: ["acoustic guitar", "close vocal"],
			weight: 2,
		},
		{
			id: id(),
			lines: lyrics
				? "I don't have to have it figured\nJust to let the day come through"
				: "",
			name: "Chorus",
			styles: ["strings swell", "warm harmony"],
			weight: 2,
		},
		{
			id: id(),
			lines: "",
			name: "Outro",
			styles: ["piano alone", "fade"],
			weight: 1,
		},
	],
	styles: ["warm", "unhurried", "hopeful", "acoustic"],
});

export const newSection = (lyrics: boolean): Section => ({
	id: id(),
	lines: lyrics ? "" : "",
	name: "Bridge",
	styles: ["quieter", "half time"],
	weight: 1,
});

/** Sections that carry words; intro and outro stay instrumental in the draft. */
export const sung = (s: Section) => s.name !== "Intro" && s.name !== "Outro";

export const planLyrics = (p: Plan) =>
	p.sections
		.map((s) => s.lines.trim())
		.filter(Boolean)
		.join("\n");
