import { describe, expect, it } from "vitest";
import { routingOrder } from "./channels";

describe("routingOrder", () => {
	it("appends a channel linked at sign-up that the stored order doesn't list", () => {
		expect(routingOrder({ channelOrder: ["push"] }, ["telegram"])).toEqual([
			"push",
			"telegram",
		]);
		expect(routingOrder(undefined, ["telegram"])).toEqual(["push", "telegram"]);
	});
});
