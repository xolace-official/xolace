import { describe, expect, it } from "vitest";
import { balanceView } from "./plus-credits-model";

const DEC_1 = "2026-12-01";

describe("balanceView: allotted and purchased credits (#970)", () => {
	it("splits the balance, each with what it buys in talk and music", () => {
		expect(
			balanceView({
				allotted: 300,
				purchased: 1200,
				refillsOn: DEC_1,
				settling: false,
			})
		).toEqual({
			allotted: {
				a11y: "Allotted credits: 300, ≈ 5 min of talk or 3 of music. Refills on 1 December.",
				credits: "300",
				line: "≈ 5 min of talk or 3 of music · Refills on 1 December",
			},
			kind: "ready",
			purchased: {
				a11y: "Purchased credits: 1,200, ≈ 20 min of talk or 12 of music. Never expire.",
				credits: "1,200",
				line: "≈ 20 min of talk or 12 of music · Never expire",
			},
		});
	});

	it("rounds minutes down, and never says ≈ 0", () => {
		const view = balanceView({
			allotted: 59,
			purchased: 0,
			refillsOn: DEC_1,
			settling: false,
		});
		expect(view.kind === "ready" && view.allotted.line).toBe(
			"Under a minute of talk or music · Refills on 1 December"
		);
		expect(view.kind === "ready" && view.purchased.line).toBe(
			"None left · Never expire"
		);
		const one = balanceView({
			allotted: 119,
			purchased: 0,
			refillsOn: "2027-01-01",
			settling: false,
		});
		expect(one.kind === "ready" && one.allotted.line).toBe(
			"≈ 1 min of talk or 1 of music · Refills on 1 January"
		);
	});

	it("shows nothing while the credits load", () => {
		expect(balanceView(undefined)).toEqual({ kind: "loading" });
	});

	it("shows no number while a talk's charge settles", () => {
		expect(
			balanceView({
				allotted: 0,
				purchased: 0,
				refillsOn: DEC_1,
				settling: true,
			})
		).toEqual({ kind: "settling", line: "Updating after your talk…" });
	});
});
