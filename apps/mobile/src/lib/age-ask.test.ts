import { ConvexError } from "convex/values";
import { expect, it } from "vitest";
import { isAgeRefusal } from "./age-ask";

it("knows an age refusal from the server", () => {
	expect(isAgeRefusal(new ConvexError({ code: "age_required" }))).toBe(true);
	expect(
		isAgeRefusal(new ConvexError({ code: "age_restricted", status: "13_17" }))
	).toBe(true);
	expect(isAgeRefusal(new ConvexError({ code: "rate_limited" }))).toBe(false);
	expect(isAgeRefusal(new Error("offline"))).toBe(false);
});
