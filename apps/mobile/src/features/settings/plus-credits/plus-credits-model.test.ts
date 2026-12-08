import { describe, expect, it } from "vitest";
import { balanceView } from "./plus-credits-model";

const DEC_1 = "2026-12-01";

describe("balanceView: allotted and purchased credits (#970)", () => {
	it("keeps allotted and purchased credits apart, with their own numbers", () => {
		expect(
			balanceView({
				allotted: 300,
				purchased: 1200,
				refillsOn: DEC_1,
				settling: false,
			})
		).toMatchObject({
			allotted: { credits: "300" },
			kind: "ready",
			purchased: { credits: "1,200" },
		});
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
		).toMatchObject({ kind: "settling" });
	});
});
