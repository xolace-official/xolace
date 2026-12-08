import { describe, expect, it } from "vitest";
import { plusCard } from "@/features/settings/home/home-model";

describe("plusCard", () => {
	const DEC_1 = "2026-12-01";

	it("while Xolace+ loads: neither the offer nor the credits", () => {
		expect(plusCard("loading", undefined)).toMatchObject({ kind: "loading" });
		expect(plusCard("loading", { refillsOn: DEC_1, total: 300 }).kind).toBe(
			"loading"
		);
	});

	it("while the credits load: no line, never an empty or locked state", () => {
		expect(plusCard("plus", undefined)).toMatchObject({
			kind: "plus",
			line: null,
		});
		expect(plusCard("free", undefined)).toMatchObject({
			kind: "free",
			line: null,
		});
	});

	it("while a talk's charge settles: no line, never zero credits (#974 review)", () => {
		const settling = { refillsOn: DEC_1, settling: true, total: 0 };
		expect(plusCard("free", settling)).toMatchObject({ line: null });
		expect(plusCard("plus", settling)).toMatchObject({ line: null });
		expect(
			plusCard("plus", { ...settling, settling: false, total: 180 })
		).toMatchObject({ line: expect.stringContaining("3 min of talk") });
	});
});
