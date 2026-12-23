import { describe, expect, it } from "vitest";
import {
	heldEmptyMode,
	kindlingCardMode,
	kindlingEmptyMode,
} from "./card-mode";

const MARK = { sessionId: "s1", startedAt: 1 };

describe("kindlingEmptyMode", () => {
	it("waits while the entitlement loads; a Plus answer from either source counts at once", () => {
		expect(
			kindlingEmptyMode({ plus: "loading", settingUp: undefined })
		).toBeUndefined();
		expect(kindlingEmptyMode({ plus: "plus", settingUp: MARK })).toBe(
			"setting-up"
		);
		expect(kindlingEmptyMode({ plus: "plus", settingUp: null })).toBe("plus");
	});

	it("shows free members theirs being set up, else what Xolace+ adds, once it knows (#1335)", () => {
		expect(kindlingEmptyMode({ plus: "free", settingUp: MARK })).toBe(
			"setting-up"
		);
		expect(kindlingEmptyMode({ plus: "free", settingUp: null })).toBe("free");
		expect(
			kindlingEmptyMode({ plus: "free", settingUp: undefined })
		).toBeUndefined();
	});
});

describe("kindlingCardMode", () => {
	it("shows a live kindling whatever else is set", () => {
		expect(kindlingCardMode({ id: "k" }, "setting-up")).toBe("live");
		expect(kindlingCardMode({ id: "k" }, "free")).toBe("live");
		expect(kindlingCardMode({ id: "k" }, undefined)).toBe("live");
	});

	it("shows the empty mode with none", () => {
		expect(kindlingCardMode(null, "plus")).toBe("plus");
		expect(kindlingCardMode(null, "free")).toBe("free");
		expect(kindlingCardMode(null, "setting-up")).toBe("setting-up");
		expect(kindlingCardMode(null, undefined)).toBeUndefined();
	});

	it("waits while the kindling loads", () => {
		expect(kindlingCardMode(undefined, "plus")).toBeUndefined();
	});
});

describe("heldEmptyMode", () => {
	it("keeps the last mode while a re-read loads (free → Xolace+ mid-session)", () => {
		const free = kindlingEmptyMode({ plus: "free", settingUp: null });
		const loading = kindlingEmptyMode({ plus: "plus", settingUp: undefined });
		expect(loading).toBeUndefined();
		expect(heldEmptyMode(free, loading)).toBe("free");
		expect(heldEmptyMode(free, "plus")).toBe("plus");
	});
});
