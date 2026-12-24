import { describe, expect, it } from "vitest";
import { describeError } from "./sign-in-errors";

describe("describeError", () => {
	it("keeps only the safe fields of an object", () => {
		const out = describeError({
			body: "secret-response",
			code: "E1",
			status: 500,
			token: "tok_123",
		});
		expect(out).toBe("code: E1\nstatus: 500");
		expect(out).not.toContain("secret");
		expect(out).not.toContain("tok_");
	});
});
