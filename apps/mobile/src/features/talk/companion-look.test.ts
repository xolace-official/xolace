import { describe, expect, it } from "vitest";
import { LINEUP } from "@/components/xolace-face/volume/companions";
import { TALK_LOOKS } from "@/lib/talk/talk-looks";
import { LOOK_ORDER, LOOKS, lookAt, lookIndex } from "./companion-look";

describe("Talk's companion looks", () => {
	it("draws every saved look id, retired ones included", () => {
		for (const look of TALK_LOOKS) {
			expect(LOOKS[look]).toBeDefined();
		}
	});

	it("offers each of the five companions once", () => {
		const bodies = LOOK_ORDER.map((look) => LOOKS[look].body);
		expect([...bodies].sort()).toEqual([...LINEUP].sort());
	});

	it("draws a retired look as Flux and selects the first", () => {
		for (const look of ["theme", "chalk"] as const) {
			expect(LOOK_ORDER).not.toContain(look);
			expect(LOOKS[look]).toBe(LOOKS.xolace);
			expect(lookAt(lookIndex(look))).toBe("xolace");
		}
	});
});
