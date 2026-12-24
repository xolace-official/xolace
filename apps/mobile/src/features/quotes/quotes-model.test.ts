import { describe, expect, it } from "vitest";
import {
	type CatalogueRow,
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

	it("falls back to Poster when Xolace+ lapsed", () => {
		expect(shownBackground("dunes", list, "free").key).toBe("poster");
	});
});

describe("tileTap", () => {
	const list = resolveBackgrounds(ROWS, STILLS);
	const [, first, , dunes] = list;

	it("opens Xolace+ for a free account on a Plus tile, without applying it", () => {
		expect(tileTap(dunes, "poster", "free")).toBe("plus");
	});

	it("neither applies nor opens Xolace+ on a Plus tile while it loads", () => {
		expect(tileTap(dunes, "poster", "loading")).toBe("wait");
		expect(tileTap(first, "poster", "loading")).toBe("apply");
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
