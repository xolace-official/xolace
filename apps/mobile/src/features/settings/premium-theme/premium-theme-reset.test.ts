import { describe, expect, it } from "vitest";
import { planPremiumThemeReset } from "./premium-theme-reset";

const LAPSE = {
	colorThemeId: "velvet",
	currentTheme: "velvet-dark",
	plus: "free" as const,
	previousTheme: null,
	storedTheme: "dark",
};

describe("planPremiumThemeReset", () => {
	it("never revokes before the entitlement resolves", () => {
		expect(planPremiumThemeReset({ ...LAPSE, plus: "loading" })).toBeNull();
	});

	it("never revokes an active Plus user", () => {
		expect(planPremiumThemeReset({ ...LAPSE, plus: "plus" })).toBeNull();
	});

	it("re-applies the stored base on a live premium theme", () => {
		expect(planPremiumThemeReset(LAPSE)).toEqual({
			applyBaseTheme: "dark",
			clearPreviousTheme: false,
		});
	});

	it("clears a premium theme stashed by night mode", () => {
		expect(
			planPremiumThemeReset({ ...LAPSE, previousTheme: "velvet-dark" })
		).toEqual({ applyBaseTheme: "dark", clearPreviousTheme: true });
	});
});
