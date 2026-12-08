import { describe, expect, it } from "vitest";
import { allowlisted } from "./gift-analytics";

describe("gift events (#1024)", () => {
	it("never sends a gift's code, only its kind", () => {
		const sneaked = {
			code: "K7QX-29PM",
			kind: "credits",
		} as unknown as Parameters<typeof allowlisted<"gift_link_shared">>[1];
		expect(allowlisted("gift_link_shared", sneaked)).toEqual({
			kind: "credits",
		});
	});
});
