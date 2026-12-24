import { describe, expect, it } from "vitest";
import {
	themeCards,
	themeTap,
} from "@/features/settings/appearance/appearance-model";

describe("themes", () => {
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
});
