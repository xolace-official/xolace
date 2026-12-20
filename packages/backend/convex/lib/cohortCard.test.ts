import { describe, expect, it } from "vitest";
import type { CohortEmotion } from "./cohortCard";
import { deriveCohortCardState, isCohortMatch } from "./cohortCard";

describe("isCohortMatch", () => {
	const cases: {
		name: string;
		primary: string;
		secondary?: string;
		target: CohortEmotion;
		expected: boolean;
	}[] = [
		{
			expected: true,
			name: "match on secondary",
			primary: "anger",
			secondary: "sadness",
			target: "sadness",
		},
		{
			expected: false,
			name: "match on neither",
			primary: "anger",
			secondary: "fear",
			target: "sadness",
		},
	];

	for (const c of cases) {
		it(c.name, () => {
			expect(
				isCohortMatch(
					{ primaryEmotion: c.primary, secondaryEmotion: c.secondary },
					c.target
				)
			).toBe(c.expected);
		});
	}

	it("ignores safeguardLevel entirely", () => {
		const match = { primaryEmotion: "sadness", secondaryEmotion: undefined };
		for (const level of ["none", "gentle", "elevated", "crisis", undefined]) {
			const row = { ...match, safeguardLevel: level };
			expect(isCohortMatch(row, "sadness")).toBe(true);
		}
	});
});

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
