import { describe, expect, it } from "vitest";
import { QUOTE_COPY } from "./copy";
import {
	backgroundToShow,
	type CatalogueRow,
	keptBackground,
	keptCard,
	reasonLine,
	reflectSeed,
	resolveBackgrounds,
	shownBackground,
	tileTap,
} from "./quotes-model";

const ROWS: CatalogueRow[] = [
	{ ink: "dark", key: "poster", kind: "still", name: "Poster", plus: false },
	{
		ink: "light",
		key: "first-light",
		kind: "still",
		name: "First light",
		plus: false,
	},
	{ ink: "light", key: "night", kind: "still", name: "Night", plus: false },
	{ ink: "light", key: "dunes", kind: "still", name: "Dunes", plus: true },
	{
		ink: "light",
		key: "newer-still",
		kind: "still",
		name: "Newer",
		plus: true,
	},
	{
		audioUrl: "https://x/rain.m4a",
		ink: "light",
		key: "rain-window",
		kind: "loop",
		name: "Rain window",
		plus: false,
		posterUrl: "https://x/rain.webp",
		videoUrl: "https://x/rain.mp4",
	},
	{ ink: "light", key: "unhosted", kind: "loop", name: "Unhosted", plus: true },
	{
		ink: "light",
		key: "hearth",
		kind: "loop",
		name: "Hearth",
		plus: true,
		videoUrl: "https://x/hearth.mp4",
	},
];
const STILLS = { dunes: 2, "first-light": 1 };

describe("shownBackground", () => {
	const list = resolveBackgrounds(ROWS, STILLS);

	it("shows the saved choice", () => {
		expect(shownBackground("dunes", list, "plus").key).toBe("dunes");
		expect(shownBackground("first-light", list, "free").key).toBe(
			"first-light"
		);
	});

	it("falls back to Poster when Xolace+ lapsed", () => {
		expect(shownBackground("dunes", list, "free").key).toBe("poster");
	});

	it("keeps a saved Plus background while Xolace+ loads", () => {
		expect(shownBackground("dunes", list, "loading").key).toBe("dunes");
	});
});

describe("backgroundToShow", () => {
	const dunes = ROWS[3];
	const show = (o: Partial<Parameters<typeof backgroundToShow>[0]>) =>
		backgroundToShow({
			catalogue: ROWS,
			plus: "plus",
			remembered: null,
			saved: "first-light",
			stills: STILLS,
			...o,
		});

	it("shows the saved choice once the catalogue, the choice and Xolace+ are known", () => {
		expect(show({})).toMatchObject({
			background: { key: "first-light" },
			settled: true,
		});
		expect(show({ plus: "free", saved: "dunes" })).toMatchObject({
			background: { key: "poster" },
			settled: true,
		});
	});

	it("waits for Xolace+ before settling on a saved Plus background", () => {
		expect(
			show({ plus: "loading", remembered: dunes, saved: "dunes" })
		).toMatchObject({
			background: { key: "dunes" },
			settled: false,
		});
		expect(show({ plus: "loading", saved: "first-light" }).settled).toBe(true);
	});

	it("never shows a remembered Plus background once Xolace+ has lapsed", () => {
		expect(
			show({ catalogue: undefined, plus: "free", remembered: dunes }).background
				.key
		).toBe("poster");
	});
});

describe("keptBackground", () => {
	const list = resolveBackgrounds(ROWS, STILLS);

	it("is the one it was kept with, never gated", () => {
		expect(keptBackground("dunes", list).key).toBe("dunes");
	});
});

describe("tileTap", () => {
	const list = resolveBackgrounds(ROWS, STILLS);
	const dunes = list[3];
	const first = list[1];

	it("opens Xolace+ for a free account on a Plus tile, without applying it", () => {
		expect(tileTap(dunes, "poster", "free")).toBe("plus");
	});

	it("applies a free tile, or any tile with Xolace+", () => {
		expect(tileTap(first, "poster", "free")).toBe("apply");
		expect(tileTap(dunes, "poster", "plus")).toBe("apply");
	});

	it("neither applies nor opens Xolace+ on a Plus tile while it loads", () => {
		expect(tileTap(dunes, "poster", "loading")).toBe("wait");
		expect(tileTap(first, "poster", "loading")).toBe("apply");
	});
});

describe("reasonLine", () => {
	it("shows the gate to a free account who would have had their own", () => {
		expect(
			reasonLine({
				hasSessionToday: true,
				sessionLocked: true,
				type: "curated",
			})
		).toEqual({ gate: true, text: QUOTE_COPY.reason.locked });
	});
});

describe("reflectSeed", () => {
	it("never seeds a flagged reply, over a live session, or nothing", () => {
		expect(
			reflectSeed({ flagged: true, reply: "x", sessionActive: false })
		).toBeNull();
		expect(
			reflectSeed({ flagged: false, reply: "x", sessionActive: true })
		).toBeNull();
		expect(
			reflectSeed({ flagged: false, reply: "  ", sessionActive: false })
		).toBeNull();
		expect(reflectSeed({ flagged: false, sessionActive: false })).toBeNull();
	});
});

describe("keptCard", () => {
	it("keeps a flagged reply's flag and drops an empty one", () => {
		const card = keptCard({
			_id: "q2",
			date: "2026-11-03",
			reply: " ",
			replyModeration: { flagged: true },
			text: "Small steps.",
		});
		expect(card.flagged).toBe(true);
		expect(card.reply).toBeUndefined();
		expect(card.background).toBeUndefined();
	});
});
