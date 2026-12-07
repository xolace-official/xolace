import { describe, expect, it } from "vitest";
import { consumesBack } from "@/features/intake/v2/intake-back";

describe("consumesBack", () => {
	it("lets back leave the app from the founder letter", () => {
		expect(consumesBack("letter")).toBe(false);
	});
});
