import { describe, expect, it } from "vitest";

import { ceilingFrom } from "./make-model";

describe("ceilingFrom: the minutes typed into the ceiling field", () => {
	it.each(["", "0", "-5", "2.5", "50001", "1e3", "abc"])(
		"refuses %o: never removed, never nonsense",
		(text) => {
			expect(ceilingFrom(text)).toBeNull();
		}
	);
});
