/**
 * PROTOTYPE (wayfinder "The shelf and a support kit's page", #1192). Throwaway: never merged.
 * Shelf fixtures only: nothing here reads or writes Convex. Partner names are the
 * shortlist from #1209, used as placeholders: none has agreed to anything.
 */
import { INSTALLED_KIT, type ProtoItem, XOLACE_CONTENT } from "./fixtures";

export type Maker =
	| { kind: "user"; name: string; campus: string }
	| { kind: "xolacer"; name: string; specialty: string }
	| { kind: "partner"; partner: string }
	| { kind: "team" };

export interface ShelfKit {
	cover: number;
	/** Xolace team's order inside a need; undefined = not picked. */
	curated?: number;
	/** How well it fits this user, from memory and anticipated moments. */
	fit: number;
	/** Why it fits, in the user's own terms; shown only to them. */
	fitWhy?: string;
	forWhen: string;
	id: string;
	isNew?: boolean;
	items: ProtoItem[];
	maker: Maker;
	name: string;
	needs: string[];
	/** The maker's note, in their words. Never enters memory. */
	note?: string;
	remixOf?: { kit: string; by: string } | "gone";
}

/** What Xolace knows is coming for this user (memory and anticipated moments). */
export const MOMENT = {
	line: "Your first exam is Monday",
	need: "Exams",
};

export const SHELF_NEEDS = [
	{ blurb: "Revising, the night before, the wait for results", need: "Exams" },
	{ blurb: "Head won't switch off", need: "Can't sleep" },
	{ blurb: "When Monday feels like a wall", need: "Sunday dread" },
	{ blurb: "The first weeks after", need: "A breakup" },
	{ blurb: "Missing people, food, your own bed", need: "Homesick" },
	{ blurb: "When the month runs out first", need: "Money worries" },
] as const;

const x = (key: string, over: Partial<ProtoItem> = {}): ProtoItem => {
	const base = XOLACE_CONTENT.find((i) => i.key === key);
	if (!base) {
		throw new Error(key);
	}
	return { ...base, drafted: false, ...over };
};

const plain = (
	key: string,
	name: string,
	whenToUse: string,
	howToTell: string,
	steps: string[],
	action?: ProtoItem["action"]
): ProtoItem => ({
	action,
	drafted: false,
	howToTell,
	key,
	kind: "plain",
	name,
	steps,
	whenToUse,
});

const track = (key: string, name: string, whenToUse: string): ProtoItem => ({
	drafted: false,
	howToTell: "You stop checking the time",
	key,
	kind: "track",
	name,
	steps: [],
	whenToUse,
});

export const SHELF: ShelfKit[] = [
	{
		cover: 0,
		curated: 2,
		fit: 0.95,
		fitWhy: "For Monday · has Reset, which keeps helping you",
		forWhen: "The night before an exam, when your head won't stop",
		id: "night-before",
		items: [
			x("x-reset"),
			plain(
				"nb-bag",
				"Pack your bag tonight",
				"When you keep picturing forgetting something",
				"Bag by the door, nothing left to check",
				["Pen, ID, water, snack", "Put it by the door"]
			),
			track("nb-rain", "Rain on a tin roof", "When you can't switch off"),
			plain(
				"nb-text",
				"Text someone sitting it too",
				"When you feel like the only one panicking",
				"Someone replied",
				["One line is enough"],
				{ slot: "Someone on your course", type: "reachOut" }
			),
		],
		maker: { campus: "UG", kind: "user", name: "Kwame" },
		name: "Night before the exam",
		needs: ["Exams"],
		note: "I made this after I blanked in my first-year finals. Packing the bag is the one that actually lets me sleep.",
	},
	{
		cover: 2,
		curated: 1,
		fit: 0.8,
		fitWhy: "For Monday",
		forWhen: "Exam week, when it's all piling up",
		id: "exam-week-ama",
		items: [
			x("x-xolacer", { name: "Talk to Ama" }),
			x("x-reflect"),
			plain(
				"ew-pomo",
				"25 on, 5 off",
				"When you've read the same page three times",
				"You've done two rounds",
				["Start the timer", "Stand up on the break"],
				{ minutes: 25, type: "timer" }
			),
			x("x-read"),
		],
		maker: { kind: "xolacer", name: "Ama", specialty: "Exam stress" },
		name: "Exam week, with Ama",
		needs: ["Exams"],
		note: "I've sat with a lot of people in exam week. These are the things they come back to.",
	},
	{
		cover: 4,
		curated: 3,
		fit: 0.6,
		forWhen: "Revising without spiralling",
		id: "study-knust",
		items: [
			plain(
				"sk-one",
				"One topic, one page",
				"When the syllabus looks endless",
				"One page done",
				["Pick the smallest topic", "Write one page on it"]
			),
			x("x-reset"),
			x("x-vent"),
		],
		maker: { kind: "partner", partner: "KNUST Counselling Centre" },
		name: "Study without spiralling",
		needs: ["Exams"],
	},
	{
		cover: 3,
		curated: 1,
		fit: 0.7,
		fitWhy: "You've had a few late nights",
		forWhen: "When it's 2am and your head is still going",
		id: "sleep-team",
		items: [
			track("sl-rain", "Rain on a tin roof", "When the room's too quiet"),
			plain(
				"sl-phone",
				"Phone across the room",
				"When you keep checking it",
				"You can't reach it from bed",
				["Alarm on, then put it down"]
			),
			x("x-reset"),
		],
		maker: { kind: "team" },
		name: "When sleep won't come",
		needs: ["Can't sleep"],
	},
	{
		...INSTALLED_KIT,
		curated: 1,
		fit: 0.5,
		id: "sunday-efua",
		maker: { campus: "KNUST", kind: "user", name: "Efua" },
		note: "The whole week is too much. The morning isn't.",
	},
	{
		cover: 5,
		fit: 0.45,
		forWhen: "Sunday night, after church, before the week",
		id: "sunday-yaw",
		isNew: true,
		items: INSTALLED_KIT.items.slice(0, 3),
		maker: { campus: "Ashesi", kind: "user", name: "Yaw" },
		name: "Mine, for Sunday nights",
		needs: ["Sunday dread"],
		remixOf: { by: "Efua · KNUST", kit: "Sunday dread, sorted" },
	},
	{
		cover: 1,
		curated: 1,
		fit: 0.3,
		forWhen: "The first weeks after it ends",
		id: "breakup-abena",
		items: [
			x("x-vent"),
			plain(
				"br-later",
				"Delete the photos later, not tonight",
				"When you want to wipe everything at 1am",
				"You waited until morning",
				["Archive, don't delete"]
			),
			plain(
				"br-eat",
				"Eat with someone",
				"When you're skipping meals",
				"You ate a proper meal",
				[],
				{ slot: "A friend who'll just sit with you", type: "reachOut" }
			),
		],
		maker: { campus: "UCC", kind: "user", name: "Abena" },
		name: "First weeks after",
		needs: ["A breakup"],
		note: "Nothing here fixes it. It just gets you to the next day.",
	},
	{
		cover: 2,
		curated: 1,
		fit: 0.35,
		forWhen: "When you miss home more than you expected",
		id: "home-bliss",
		items: [
			plain(
				"hm-cook",
				"Cook something from home",
				"When the dining hall food tastes of nothing",
				"The room smells like home",
				["Call home for the recipe"]
			),
			x("x-reflect"),
		],
		maker: { kind: "partner", partner: "Bliss Yoga Accra" },
		name: "Far from home",
		needs: ["Homesick"],
	},
	{
		cover: 4,
		curated: 1,
		fit: 0.2,
		forWhen: "When the month runs out before the money does",
		id: "money-team",
		items: [
			plain(
				"mn-list",
				"Write down what's fixed",
				"When it all feels like one big number",
				"Two lists: fixed and flexible",
				["Rent, fees, transport", "Everything else"]
			),
			x("x-vent"),
		],
		maker: { kind: "team" },
		name: "Money's tight this month",
		needs: ["Money worries"],
	},
];

export const kitById = (id: string) => SHELF.find((k) => k.id === id);

/** The one line under a kit's name: who made it. */
export function makerLine(m: Maker): string {
	if (m.kind === "user") {
		return `${m.name} · ${m.campus}`;
	}
	if (m.kind === "xolacer") {
		return `${m.name}, Xolacer · ${m.specialty}`;
	}
	if (m.kind === "partner") {
		return `With ${m.partner}`;
	}
	return "Xolace team";
}

/** "Vouched by Xolace" shows for Xolacers and partners: it vouches for the person. */
export const isVouched = (m: Maker) =>
	m.kind === "xolacer" || m.kind === "partner";

export const makerKey = (m: Maker) =>
	m.kind === "user" ? `${m.name}-${m.campus}` : m.kind;

export function remixLine(k: ShelfKit): string | null {
	if (!k.remixOf) {
		return null;
	}
	return k.remixOf === "gone"
		? "Remixed from a kit on Xolace"
		: `Remixed from ${k.remixOf.kit} by ${k.remixOf.by}`;
}

export const SHELF_COPY = {
	crisis: "Not safe right now? Get help now",
	disclaimer: "Tips from people, not medical advice or treatment.",
	vouched: "Vouched by Xolace",
	vouchedWhy:
		"We know who made this. It's not a promise that it will work for you: only you can tell that.",
};
