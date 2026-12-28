import { describe, expect, it } from "vitest";
import { COPY } from "./copy";
import { BUSY_MESSAGE, LIMIT_MESSAGE, RESOURCES } from "./dev/fixtures";
import { resourceRows, stageOf, waitError } from "./reflect-model";

describe("stageOf", () => {
	it("waits while processing, and on an error (the words are kept there)", () => {
		expect(stageOf("processing")).toBe("wait");
		expect(stageOf("error")).toBe("wait");
	});
});

describe("resourceRows", () => {
	it("puts the lowest priority first and opens each by its kind", () => {
		const rows = resourceRows(RESOURCES);
		expect(rows.map((r) => r.name)[0]).toBe("Xolace support");
		expect(rows[0].href).toBe("mailto:support@xolaceinc.com");
		expect(rows[1].href).toBe("tel:0800678678");
		expect(rows[1].sub).toBe("0800 678 678 · free, 24/7");
		expect(rows.at(-1)?.href).toBe("https://findahelpline.com");
	});
});

describe("waitError", () => {
	it("offers support, not a retry, when the safeguard said no", () => {
		expect(waitError("content_policy_violation", "plus")).toEqual({
			body: COPY.wait.rejected,
			kind: "rejected",
		});
	});

	it("offers help beside the retry when an outage left the words unread", () => {
		expect(waitError(BUSY_MESSAGE, "free", "entry_unread")).toEqual({
			body: `${BUSY_MESSAGE} ${COPY.wait.unreadHelp}`,
			kind: "unread",
		});
	});

	it("keeps Try again at the cap for Plus or while Xolace+ loads, and for other failures", () => {
		expect(waitError(LIMIT_MESSAGE, "plus").kind).toBe("failed");
		expect(waitError(LIMIT_MESSAGE, "loading").kind).toBe("failed");
		expect(waitError("Network down", "free")).toEqual({
			body: "Network down",
			kind: "failed",
		});
	});

	it("reads the session's error code before its message", () => {
		expect(
			waitError("Rephrased refusal", "plus", "content_policy_violation")
		).toEqual({
			body: COPY.wait.rejected,
			kind: "rejected",
		});
		expect(
			waitError("Slow down a little.", "free", "reflection_rate_limited")
		).toEqual({
			body: `Slow down a little. ${COPY.wait.limitMore}`,
			kind: "limit",
		});
		expect(
			waitError("Slow down a little.", "plus", "reflection_rate_limited").kind
		).toBe("failed");
	});
});
