import { describe, expect, it } from "vitest";
import {
	heldEmptyMode,
	kindlingCardMode,
	kindlingEmptyMode,
} from "./card-mode";

const MARK = { sessionId: "s1", startedAt: 1 };

const NOW = 1000;
const USED = {
	buyingMakesOne: true,
	nextFreeAt: NOW + 1,
	status: "used",
} as const;

describe("kindlingEmptyMode", () => {
	it("on Plus, never waits for the free week", () => {
		const plus = { now: NOW, plus: "plus", week: undefined } as const;
		expect(kindlingEmptyMode({ ...plus, settingUp: MARK })).toBe("setting-up");
		expect(kindlingEmptyMode({ ...plus, settingUp: null })).toBe("open");
	});

	it("waits while the entitlement, the setting-up or a free member's week loads", () => {
		const free = {
			now: NOW,
			plus: "free",
			settingUp: null,
			week: USED,
		} as const;
		expect(kindlingEmptyMode({ ...free, plus: "loading" })).toBeUndefined();
		expect(
			kindlingEmptyMode({ ...free, settingUp: undefined })
		).toBeUndefined();
		expect(kindlingEmptyMode({ ...free, week: undefined })).toBeUndefined();
	});

	it("shows free members theirs being set up, whatever their week (#1335)", () => {
		expect(
			kindlingEmptyMode({
				now: NOW,
				plus: "free",
				settingUp: MARK,
				week: undefined,
			})
		).toBe("setting-up");
	});

	it("invites a session while the free week is open, else pitches Xolace+ (#1336)", () => {
		const free = { now: NOW, plus: "free", settingUp: null } as const;
		expect(kindlingEmptyMode({ ...free, week: { status: "open" } })).toBe(
			"open"
		);
		expect(kindlingEmptyMode({ ...free, week: USED })).toBe("pitch");
		expect(
			kindlingEmptyMode({
				...free,
				week: { buyingMakesOne: true, status: "off" },
			})
		).toBe("pitch");
	});

	it("opens a used week the moment it ends, before the server is asked again (#1336)", () => {
		expect(
			kindlingEmptyMode({
				now: USED.nextFreeAt,
				plus: "free",
				settingUp: null,
				week: USED,
			})
		).toBe("open");
	});
});

describe("kindlingCardMode", () => {
	it("shows a live kindling whatever else is set", () => {
		expect(kindlingCardMode({ id: "k" }, "setting-up")).toBe("live");
		expect(kindlingCardMode({ id: "k" }, "pitch")).toBe("live");
		expect(kindlingCardMode({ id: "k" }, undefined)).toBe("live");
	});

	it("shows the empty mode with none", () => {
		expect(kindlingCardMode(null, "open")).toBe("open");
		expect(kindlingCardMode(null, "pitch")).toBe("pitch");
		expect(kindlingCardMode(null, "setting-up")).toBe("setting-up");
		expect(kindlingCardMode(null, undefined)).toBeUndefined();
	});

	it("waits while the kindling loads", () => {
		expect(kindlingCardMode(undefined, "open")).toBeUndefined();
	});
});

describe("heldEmptyMode", () => {
	it("keeps the last mode while a re-read loads (free → Xolace+ mid-session)", () => {
		const pitch = kindlingEmptyMode({
			now: NOW,
			plus: "free",
			settingUp: null,
			week: USED,
		});
		const loading = kindlingEmptyMode({
			now: NOW,
			plus: "plus",
			settingUp: undefined,
			week: USED,
		});
		expect(loading).toBeUndefined();
		expect(heldEmptyMode(pitch, loading)).toBe("pitch");
		expect(heldEmptyMode(pitch, "open")).toBe("open");
	});
});
