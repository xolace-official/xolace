import { describe, expect, it } from "vitest";
import { balanceView } from "./plus-credits-model";

const DEC_1 = "2026-12-01";

describe("balanceView: allotted and purchased credits (#970)", () => {
	it("splits the balance, each with its talk minutes", () => {
		expect(
			balanceView({
				allotted: 300,
				purchased: 1200,
				refillsOn: DEC_1,
				settling: false,
			})
		).toEqual({
			allotted: {
				a11y: "Allotted credits: 300, ≈ 5 talk minutes. Refills on 1 December.",
				credits: "300",
				line: "≈ 5 talk minutes · Refills on 1 December",
			},
			kind: "ready",
			purchased: {
				a11y: "Purchased credits: 1,200, ≈ 20 talk minutes. Never expire.",
				credits: "1,200",
				line: "≈ 20 talk minutes · Never expire",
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
			"Under a talk minute · Refills on 1 December"
		);
		expect(view.kind === "ready" && view.purchased.line).toBe(
			"No talk minutes · Never expire"
		);
		const one = balanceView({
			allotted: 119,
			purchased: 0,
			refillsOn: "2027-01-01",
			settling: false,
		});
		expect(one.kind === "ready" && one.allotted.line).toBe(
			"≈ 1 talk minute · Refills on 1 January"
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
