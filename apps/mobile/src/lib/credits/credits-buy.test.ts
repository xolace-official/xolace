/**
 * What credits buy, named in both things they pay for. Failure modes: credits
 * read as talk only; a rounding that promises more than they buy; "≈ 0".
 */
import { describe, expect, it } from "vitest";
import { creditsBuy, PLUS_MONTHLY_CREDITS } from "./credits-buy";

describe("creditsBuy", () => {
	it("names talk and music, rounded down", () => {
		expect(creditsBuy(1200)).toBe("≈ 20 min of talk or 12 of music");
		expect(creditsBuy(299)).toBe("≈ 4 min of talk or 2 of music");
	});

	it("says a minute of talk that can't buy a minute of music", () => {
		expect(creditsBuy(90)).toBe("≈ 1 min of talk, under a minute of music");
	});

	it("never says ≈ 0", () => {
		expect(creditsBuy(30)).toBe("Under a minute of talk or music");
		expect(creditsBuy(0)).toBe("None left");
	});

	it("matches the server's Plus allotment of 30 talk minutes", () => {
		expect(creditsBuy(PLUS_MONTHLY_CREDITS)).toBe(
			"≈ 30 min of talk or 18 of music"
		);
	});
});
