import { describe, expect, it } from "vitest";
import {
	MIRROR_FREE,
	MIRROR_FREE_SAGE,
} from "@/features/settings/mirror/dev/fixtures";
import { orbTap } from "@/features/settings/mirror/mirror-model";

describe("orbTap", () => {
	it("free: a named voice only plays, and the line describes it", () => {
		expect(orbTap("sage", MIRROR_FREE)).toEqual({
			choose: null,
			focus: "sage",
			preview: { play: "sage" },
		});
		expect(orbTap("sage", MIRROR_FREE_SAGE).preview).toBe("stop");
	});
});
