import { describe, expect, it } from "vitest";
import { resourceUrl } from "./talk-model";

describe("resourceUrl", () => {
	const resource = {
		label: "Line",
		priority: 1,
		source: "crisis_line",
		value: "112",
	} as const;

	it("calls a number, opens a page, writes a mail", () => {
		expect(resourceUrl({ ...resource, type: "phone" })).toBe("tel:112");
		expect(
			resourceUrl({ ...resource, type: "url", value: "https://x.org" })
		).toBe("https://x.org");
		expect(resourceUrl({ ...resource, type: "email", value: "a@b.c" })).toBe(
			"mailto:a@b.c"
		);
	});
});
