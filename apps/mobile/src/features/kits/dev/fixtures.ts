import type { Id } from "@xolace/backend/dataModel";
import type { KitPageKit } from "@/components/support-kit/support-kit-model";
import type { DeviceFills } from "../items/device-fills";
import type { KitPageState } from "../kit-page-data";
import type { InstalledKit } from "../kit-page-model";
import type { InstalledRow, MadeRow, MakeOffer } from "../mine/your-kits-model";
import type { ShareKit } from "../share/use-share-kit";

/** A team kit with every field an item can carry, as the page read returns it. */
export const TEAM_KIT: KitPageKit = {
	coverKey: "dawn",
	forWhen: "The night before an exam, when your head won't stop",
	id: "kit_exam_night" as Id<"kits">,
	items: [
		{
			contentKey: "reset",
			howToTell: "Your shoulders drop and the next page feels possible.",
			itemKey: "i1",
			kind: "exercise",
			name: "A two-minute reset",
			note: "I do this in the library toilets. Nobody knows.",
			steps: [
				"Sit back",
				"Breathe in for four",
				"Out for six",
				"Again, five times",
			],
			whenToUse: "When you've read the same line three times.",
		},
		{
			action: { kind: "timer", minutes: 10 },
			howToTell:
				"You stopped when it rang, and the break didn't eat the night.",
			itemKey: "i2",
			kind: "plain",
			name: "Ten minutes off, on a timer",
			steps: ["Set it", "Walk, stretch, drink water", "Back when it rings"],
			whenToUse: "Every hour or so, before you feel you need it.",
		},
		{
			howToTell: "It's out of your head and on the page.",
			itemKey: "i3",
			kind: "vent",
			name: "Dump the worry",
			steps: [],
			whenToUse: "When the what-ifs are louder than the notes.",
		},
		{
			action: { kind: "reach_out", slot: "A friend on your course" },
			howToTell: "You laughed once, or you know you're not the only one.",
			itemKey: "i4",
			kind: "plain",
			name: "Text someone who's in it too",
			steps: ["Say where you're at", "Ask where they're at"],
			whenToUse: "When it feels like everyone else has it sorted.",
		},
	],
	maker: { credit: { kind: "team" }, type: "team" },
	name: "Exam night, sorted",
	needs: [{ label: "Exams", slug: "exams" }],
	version: 1,
};

/** A Xolacer's kit, with an item of a kind this build doesn't know (it draws as plain). */
export const XOLACER_KIT: KitPageKit = {
	...TEAM_KIT,
	coverKey: "a-cover-from-the-future",
	forWhen: "Your first week, when everyone else seems to know someone",
	id: "kit_first_week" as Id<"kits">,
	items: [
		{
			howToTell: "You said hello to one new person.",
			itemKey: "f1",
			kind: "hologram",
			name: "Something from a newer app",
			steps: ["Do the thing"],
			whenToUse: "When you're new and it's loud.",
		},
		...TEAM_KIT.items.slice(0, 3),
	],
	maker: {
		credit: { campus: "KNUST", firstName: "Ama", kind: "person" },
		type: "xolacer",
	},
	name: "First week on campus",
	needs: [
		{ label: "New place", slug: "new_place" },
		{ label: "Loneliness", slug: "loneliness" },
	],
};

/** A remix of the Xolacer's kit, with a piece of its maker's in it (#1239). */
export const REMIX_KIT: KitPageKit = {
	...TEAM_KIT,
	id: "kit_remix" as Id<"kits">,
	items: TEAM_KIT.items.map((item, i) =>
		i === 0
			? { ...item, contentKey: "piece_1", kind: "piece", name: "My calm one" }
			: item
	),
	maker: { credit: { firstName: "Kojo", kind: "person" }, type: "user" },
	name: "My first week",
	remixOf: { original: { maker: XOLACER_KIT.maker, name: XOLACER_KIT.name } },
};

/** The team kit with its exercise gone from Xolace: it draws as a plain item marked unavailable. */
export const GONE_KIT: KitPageKit = {
	...TEAM_KIT,
	items: TEAM_KIT.items.map((item, i) =>
		i === 0 ? { ...item, unavailable: true as const } : item
	),
};

/** Their copy of the team kit: one tool per item. */
export const INSTALLED: InstalledKit = {
	installId: "install_1" as Id<"kit_installs">,
	removed: [],
	tools: TEAM_KIT.items.map((item, i) => ({
		itemKey: item.itemKey,
		toolId: `tool_${i}` as Id<"memory_items">,
	})),
};

/** Their copy with the first item removed (#1236): it can be added back. */
export const INSTALLED_REMOVED: InstalledKit = {
	...INSTALLED,
	removed: ["i1"],
	tools: INSTALLED.tools.filter((tool) => tool.itemKey !== "i1"),
};

/** This install's random device key (#1235): the phone that filled INSTALLED_FILLED's slot. */
export const THIS_PHONE = "0b6f1c6e-3c2d-4f7a-9a51-2f4b8d1e7c90";

/** Their copy with the timer set to 25 minutes and the reach out slot filled from a phone contact. */
export const INSTALLED_FILLED: InstalledKit = {
	...INSTALLED,
	tools: INSTALLED.tools.map((tool) => {
		if (tool.itemKey === "i2") {
			return { ...tool, timerMinutes: 25 };
		}
		if (tool.itemKey === "i4") {
			return {
				...tool,
				reachOut: { deviceKey: THIS_PHONE, kind: "on_device" as const },
			};
		}
		return tool;
	}),
};

/** The phone contact this device keeps for INSTALLED_FILLED's slot (a test contact). */
export const FILLED_CONTACTS: DeviceFills = {
	i4: { contactId: "contact_1", name: "Kofi (test)", number: "+233200000000" },
};

/** Their copy with the slot filled from one of their people. */
export const INSTALLED_PERSON: InstalledKit = {
	...INSTALLED,
	tools: INSTALLED.tools.map((tool) =>
		tool.itemKey === "i4"
			? { ...tool, reachOut: { kind: "person" as const, name: "Ama" } }
			: tool
	),
};

/** "Your kits" with two kits added, newest first. */
export const YOUR_INSTALLED: InstalledRow[] = [TEAM_KIT, XOLACER_KIT].map(
	(kit, i) => ({
		installId: `install_${i}` as Id<"kit_installs">,
		kit: {
			coverKey: kit.coverKey,
			id: kit.id,
			itemKinds: kit.items.map((item) => item.kind),
			maker: kit.maker,
			name: kit.name,
			needs: kit.needs,
		},
	})
);

export const YOUR_MADE: MadeRow[] = YOUR_INSTALLED.slice(0, 1).map(
	({ kit }) => ({
		kit: {
			...kit,
			coverKey: "ember",
			maker: { type: "user" as const },
			remixOf: {},
		},
		state: "draft",
	})
);

export const MAKE_OFFER: MakeOffer = {
	more: 3,
	names: ["your walk round the block", "your call with Kofi"],
};

/** Share does nothing on fixtures: no backend, no link. */
export const NO_SHARE: ShareKit = {
	busy: false,
	care: false,
	closeCare: () => undefined,
	send: () => undefined,
};

/** The page as someone finds a shelf kit: not theirs, not added yet. */
export const FOUND: Extract<KitPageState, { phase: "ready" }> = {
	canShare: true,
	contacts: {},
	installed: null,
	isMaker: false,
	kit: TEAM_KIT,
	linkOnly: false,
	neverShared: false,
	phase: "ready",
	sharing: false,
	unchecked: false,
};
