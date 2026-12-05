import { describe, expect, it } from "vitest";
import { firstOfferShown } from "./offers-shown";

describe("the Make offer counted as shown (#1011)", () => {
	it("is first once per twig", () => {
		expect(firstOfferShown("twig-a")).toBe(true);
		expect(firstOfferShown("twig-a")).toBe(false);
		expect(firstOfferShown("twig-b")).toBe(true);
	});

	it("forgets the oldest twigs past what it keeps", () => {
		firstOfferShown("twig-old");
		for (let i = 0; i < 200; i += 1) {
			firstOfferShown(`twig-${i}`);
		}
		expect(firstOfferShown("twig-old")).toBe(true);
	});
});
