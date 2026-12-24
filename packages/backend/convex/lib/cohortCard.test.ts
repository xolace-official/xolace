import { describe, expect, it } from "vitest";
import { deriveCohortCardState } from "./cohortCard";

describe("deriveCohortCardState", () => {
	const cases: {
		count: number;
		expected: ReturnType<typeof deriveCohortCardState>;
	}[] = [
		{ count: 2, expected: { type: "warming" } },
		{ count: 3, expected: { type: "count", value: 3 } },
	];

	for (const c of cases) {
		it(`count=${c.count} → ${c.expected.type}`, () => {
			expect(deriveCohortCardState(c.count)).toEqual(c.expected);
		});
	}
});
