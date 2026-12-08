import { describe, expect, it } from "vitest";
import { PREMIUM_THEMES } from "@/design/themes";
import {
	cardFlip,
	modeTheme,
	PICKER_THEMES,
	pickMode,
	themeCards,
	themeNote,
	themeTap,
} from "@/features/settings/appearance/appearance-model";

describe("mode", () => {
	it("System hands Uniwind 'system'; Light and Dark keep the theme on screen", () => {
		expect(modeTheme("system", "rose")).toBe("system");
		expect(modeTheme("dark", "rose")).toBe("rose-dark");
		expect(modeTheme("light", "default")).toBe("light");
		expect(modeTheme("dark", "nope")).toBe("dark");
	});

	it("a picked theme is drawn in the stored mode, or what System shows", () => {
		expect(pickMode("system", "dark")).toBe("dark");
		expect(pickMode("light", "dark")).toBe("light");
	});
});

describe("themes", () => {
	it("lists the registry's picker themes, free first, the divider before Plus", () => {
		const cards = themeCards("default", "plus");
		expect(cards.map((c) => c.id)).toEqual(PICKER_THEMES.map((t) => t.id));
		expect(cards.filter((c) => c.firstPlus).map((c) => c.id)).toEqual([
			PREMIUM_THEMES[0].id,
		]);
		expect(cards.find((c) => c.active)?.id).toBe("default");
	});

	it("locks Plus themes on a free account, and says so", () => {
		const noir = themeCards("default", "free").find((c) => c.id === "noir");
		expect(noir).toMatchObject({ locked: true });
		expect(
			themeCards("default", "plus").find((c) => c.id === "noir")
		).toMatchObject({ locked: false });
		expect(themeTap("noir", "free")).toBe("locked");
		expect(themeTap("noir", "plus")).toBe("pick");
		expect(themeTap("quiet", "free")).toBe("pick");
	});

	it("while Xolace+ loads: nothing locked, a Plus tap waits, the note stays neutral", () => {
		const cards = themeCards("rose", "loading");
		expect(cards.some((c) => c.locked)).toBe(false);
		expect(cards.find((c) => c.id === "rose")).toMatchObject({
			active: true,
			tap: "wait",
		});
		expect(themeTap("noir", "loading")).toBe("wait");
		expect(themeTap("quiet", "loading")).toBe("pick");
		expect(themeNote("rose", "loading")).toBe(themeNote("rose", "plus"));
	});
});

describe("profile cards", () => {
	it("showing a card hidden only on this device clears it there too", () => {
		expect(cardFlip("rank", true, ["rank"])).toEqual({
			forgetOnDevice: true,
			hidden: false,
		});
		expect(cardFlip("week", false, [])).toEqual({
			forgetOnDevice: false,
			hidden: true,
		});
	});
});
