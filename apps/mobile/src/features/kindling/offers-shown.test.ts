import { describe, expect, it } from "vitest";
import { firstOfferShown } from "./offers-shown";

describe("the Make offer counted as shown (#1011)", () => {
	it("is first once per twig", () => {
		expect(firstOfferShown("twig-a")).toBe(true);
		expect(firstOfferShown("twig-a")).toBe(false);
		expect(firstOfferShown("twig-b")).toBe(true);
	});
});
