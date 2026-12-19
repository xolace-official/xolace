/**
 * PROTOTYPE (wayfinder "How a user makes a support kit", #1191). Throwaway: never merged.
 * Fixtures only: nothing here reads or writes Convex.
 */

export type ItemKind =
	| "exercise"
	| "track"
	| "read"
	| "xolacer"
	| "piece"
	| "vent"
	| "reflection"
	| "plain";

export type ItemAction =
	| { type: "timer"; minutes: number }
	| { type: "reachOut"; slot: string };

/** Something Xolace wants the maker to look at before others see this item. */
export interface ItemFlag {
	field: "name" | "whenToUse";
	reason: string;
	suggestion: string;
	why: "names-someone" | "names-condition";
}

export interface ProtoItem {
	action?: ItemAction;
	/** True when Xolace wrote these words (the reviewer sees this; no public label). */
	drafted: boolean;
	flag?: ItemFlag;
	howToTell: string;
	/** The maker chose their own words over Xolace's suggestion. */
	keptMine?: boolean;
	key: string;
	kind: ItemKind;
	name: string;
	note?: string;
	steps: string[];
	whenToUse: string;
}

export interface ProtoDraft {
	basedOn?: string;
	cover: number;
	forWhen: string;
	items: ProtoItem[];
	name: string;
	needs: string[];
}

export type MakePath = "scratch" | "tools" | "remix";

export const NEEDS = [
	"Exams",
	"Can't sleep",
	"A breakup",
	"Sunday dread",
	"Homesick",
	"Money worries",
	"Group projects",
	"First week",
] as const;

export const COVERS: readonly (readonly [string, string])[] = [
	["accent-wash", "accent"],
	["ember-wash", "ember"],
	["success-wash", "success"],
	["heavy-wash", "heavy-ink"],
	["danger-wash", "danger"],
	["surface-secondary", "muted"],
];

export const KIND_LABEL: Record<ItemKind, string> = {
	exercise: "Exercise",
	piece: "Your piece",
	plain: "Your own step",
	read: "Lantern read",
	reflection: "A reflection",
	track: "Track",
	vent: "A vent",
	xolacer: "A Xolacer",
};

export const KIND_ICON = {
	exercise: { android: "air", ios: "wind" },
	piece: { android: "music_note", ios: "music.quarternote.3" },
	plain: { android: "edit_note", ios: "square.and.pencil" },
	read: { android: "menu_book", ios: "book" },
	reflection: { android: "self_improvement", ios: "sparkles" },
	track: { android: "music_note", ios: "music.note" },
	vent: { android: "graphic_eq", ios: "waveform" },
	xolacer: { android: "group", ios: "person.2" },
} as const satisfies Record<ItemKind, { android: string; ios: string }>;

/** Confirmed tools Xolace already knows help this user (kits that make themselves). */
const MY_TOOLS: ProtoItem[] = [
	{
		drafted: false,
		howToTell: "My shoulders drop by the time I'm back",
		key: "t-walk",
		kind: "plain",
		name: "Walk the long way round",
		steps: ["Shoes on, phone in pocket", "Go round the block twice, slowly"],
		whenToUse: "When my chest goes tight before an exam",
	},
	{
		action: { slot: "Kofi", type: "reachOut" },
		drafted: false,
		flag: {
			field: "name",
			reason: "\u201cKofi\u201d is someone only you know.",
			suggestion: "Call someone who makes you laugh",
			why: "names-someone",
		},
		howToTell: "I've laughed at least once",
		key: "t-call",
		kind: "plain",
		name: "Call Kofi",
		steps: ["Call, don't text", "Ask about his day first"],
		whenToUse: "When I'm spiralling the night before",
	},
	{
		drafted: false,
		howToTell: "My breathing is slower than when I started",
		key: "t-reset",
		kind: "exercise",
		name: "Reset",
		steps: [],
		whenToUse: "When I can't stop rereading the same page",
	},
	{
		drafted: false,
		flag: {
			field: "whenToUse",
			reason:
				"Naming a condition reads as a health claim, so it can't go on the shelf.",
			suggestion: "When your thoughts start racing",
			why: "names-condition",
		},
		howToTell: "The page has two columns and I can stop",
		key: "t-worst",
		kind: "plain",
		name: "Worst case, likely case",
		steps: [
			"Write the worst thing that could happen",
			"Next to it, write what will probably happen",
		],
		whenToUse: "When my anxiety disorder flares up",
	},
	{
		drafted: false,
		howToTell: "I fall asleep before it ends",
		key: "t-rain",
		kind: "track",
		name: "Rain on a tin roof",
		steps: [],
		whenToUse: "When I can't switch off after revising",
	},
];

/** An installed kit someone else made, for the remix path. */
export const INSTALLED_KIT: ProtoDraft & { maker: string } = {
	cover: 1,
	forWhen: "Sunday evening, when Monday feels like a wall",
	items: [
		{
			action: { minutes: 10, type: "timer" },
			drafted: false,
			howToTell: "Monday morning has three lines, not thirty",
			key: "k-plan",
			kind: "plain",
			name: "Plan just Monday morning",
			note: "The whole week is too much. The morning isn't.",
			steps: ["Set the timer", "Write only what happens before noon"],
			whenToUse: "When the whole week lands on you at once",
		},
		{
			drafted: false,
			howToTell: "I'm breathing from my belly",
			key: "k-reset",
			kind: "exercise",
			name: "Reset",
			steps: [],
			whenToUse: "When the dread sits in your stomach",
		},
		{
			action: { slot: "Someone who gets it", type: "reachOut" },
			drafted: false,
			howToTell: "Someone knows how I'm doing",
			key: "k-text",
			kind: "plain",
			name: "Text someone who gets it",
			steps: ["One line is enough"],
			whenToUse: "When you feel like the only one dreading tomorrow",
		},
		{
			drafted: false,
			howToTell: "I've read to the end",
			key: "k-read",
			kind: "read",
			name: "The Sunday scaries",
			steps: [],
			whenToUse: "When you want to know why Sundays feel like this",
		},
	],
	maker: "Efua · KNUST",
	name: "Sunday dread, sorted",
	needs: ["Sunday dread"],
};

/** What Xolace offers to add from its own content. */
export const XOLACE_CONTENT: ProtoItem[] = [
	{
		drafted: true,
		howToTell: "Your breath is slower than when you started",
		key: "x-reset",
		kind: "exercise",
		name: "Reset",
		steps: [],
		whenToUse: "When your head won't slow down",
	},
	{
		drafted: true,
		howToTell: "You've said the thing out loud",
		key: "x-vent",
		kind: "vent",
		name: "Let it out",
		steps: [],
		whenToUse: "When it's too much to keep in",
	},
	{
		drafted: true,
		howToTell: "You've reached the mirror",
		key: "x-reflect",
		kind: "reflection",
		name: "Untangle it",
		steps: [],
		whenToUse: "When you can't tell what you're actually worried about",
	},
	{
		drafted: true,
		howToTell: "You've read to the end",
		key: "x-read",
		kind: "read",
		name: "Why exams feel like this",
		steps: [],
		whenToUse: "When you want to know it's not just you",
	},
	{
		drafted: true,
		howToTell: "You've sent the request",
		key: "x-xolacer",
		kind: "xolacer",
		name: "Talk to a Xolacer who's been there",
		steps: [],
		whenToUse: "When you want a person, not a tip",
	},
];

export function seedDraft(path: MakePath): ProtoDraft {
	if (path === "tools") {
		return {
			cover: 0,
			forWhen: "The night before an exam, when your head won't stop",
			items: MY_TOOLS.map((t) => ({ ...t })),
			name: "Night-before-exam kit",
			needs: ["Exams"],
		};
	}
	if (path === "remix") {
		return {
			basedOn: `${INSTALLED_KIT.name} by ${INSTALLED_KIT.maker}`,
			cover: INSTALLED_KIT.cover,
			forWhen: INSTALLED_KIT.forWhen,
			items: INSTALLED_KIT.items.map((t) => ({ ...t })),
			name: `My ${INSTALLED_KIT.name.toLowerCase()}`,
			needs: [...INSTALLED_KIT.needs],
		};
	}
	return { cover: 2, forWhen: "", items: [], name: "", needs: [] };
}

/** What Xolace drafts for a need when starting from scratch: their fitting tools plus content. */
export function draftForNeed(need: string): ProtoDraft {
	const fitting = MY_TOOLS.filter((t) => t.kind !== "track").slice(0, 3);
	return {
		cover: 2,
		forWhen: `When ${need.toLowerCase()} gets heavy`,
		items: [
			...fitting.map((t) => ({ ...t })),
			{ ...XOLACE_CONTENT[1] },
			{ ...XOLACE_CONTENT[3] },
		],
		name: `${need} kit`,
		needs: [need],
	};
}

export const MY_TOOL_CHOICES = MY_TOOLS;

export const COPY = {
	disclaimer: "Tips from people, not medical advice or treatment.",
	makeOffer: {
		body: "Walking, calling Kofi and three more keep helping you the night before an exam.",
		cta: "Make them a kit",
		title: "These keep helping you",
	},
	nameIdeas: ["Night-before-exam kit", "Head won't stop", "Exam eve"],
	title: "Your kits",
};
