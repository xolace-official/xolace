import { describe, expect, it } from "vitest";
import { CLOSED, DECLINED } from "./dev/thread-fixtures";
import { resourceRow, statusBar } from "./thread-model";

const MENTIONS_BLOCK = /block/i;

describe("statusBar", () => {
	it("says the same thing for every close, and never names a block", () => {
		const bar = statusBar(CLOSED);
		expect(bar).toMatchObject({
			findAnother: true,
			kind: "closed",
		});
		expect(
			bar.kind === "closed" && bar.copy.map((r) => r.text).join("")
		).not.toMatch(MENTIONS_BLOCK);
		expect(statusBar(DECLINED).kind === "closed").toBe(true);
	});
});

describe("resourceRow", () => {
	it("calls a phone line and opens nothing for a text one", () => {
		const call = resourceRow({ label: "988", type: "phone", value: "988" });
		expect(call).toMatchObject({ action: "Call", phone: true, url: "tel:988" });
		expect(
			resourceRow({ label: "Text HOME", type: "text", value: "to 741741" })
		).toMatchObject({ action: null, url: null });
	});
});
