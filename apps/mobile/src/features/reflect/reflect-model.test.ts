import { describe, expect, it } from "vitest";
import { COPY } from "./copy";
import { LIMIT_MESSAGE, MIRROR_TEXT, RESOURCES, SAMPLE } from "./dev/fixtures";
import {
	canSend,
	holdsArrivals,
	mirrorSentences,
	pairPhrases,
	promptFor,
	resourceRows,
	stageOf,
	waitError,
} from "./reflect-model";

describe("stageOf", () => {
	it("waits while processing, and on an error (the words are kept there)", () => {
		expect(stageOf("processing")).toBe("wait");
		expect(stageOf("error")).toBe("wait");
	});
	it("keeps a refinement on the mirror", () => {
		expect(stageOf("processing", { refining: true })).toBe("mirror");
	});
	it("shows the mirror for every mirror sub-screen, after the circle closes", () => {
		for (const s of ["mirror", "escalation", "clarify", "gave-up"] as const) {
			expect(stageOf(s)).toBe("mirror");
			expect(stageOf(s, { landing: true })).toBe("land");
		}
	});
	it("goes to Where next on path selection, and holds Heard over the reset", () => {
		expect(stageOf("path-selection")).toBe("next");
		expect(stageOf("idle", { heard: true })).toBe("heard");
	});
});

describe("pairPhrases", () => {
	const lines = mirrorSentences(MIRROR_TEXT);
	const { words } = pairPhrases(SAMPLE, lines);

	it("finds the phrases the mirror kept word for word", () => {
		const borrowed = words.filter(([, p]) => p >= 0).map(([t]) => t);
		expect(borrowed).toEqual([
			"replaying the meeting",
			"should have said",
			"Everyone else seemed fine",
			"of always feeling one step behind",
		]);
	});
	it("rebuilds your words exactly from the segments", () => {
		expect(words.map(([t]) => t).join("")).toBe(SAMPLE);
	});
	it("pairs nothing when the mirror paraphrases", () => {
		const r = pairPhrases(SAMPLE, ["The day is still with you."]);
		expect(r.words).toEqual([[SAMPLE, -1]]);
	});
});

describe("promptFor", () => {
	it("clips a reply seed between graphemes, never inside one", () => {
		const family = "👨‍👩‍👧";
		const seed = `${"x".repeat(87)}${family}tail`;
		expect(promptFor({ late: false, replySeed: seed })).toBe(
			COPY.write.replySeed(`${"x".repeat(87)}${family}…`)
		);
	});
	it("puts a reply seed first, clipped, and a month's prompt after late", () => {
		const long = "x".repeat(120);
		expect(promptFor({ late: true, replySeed: long })).toBe(
			COPY.write.replySeed(`${"x".repeat(88)}…`)
		);
		expect(promptFor({ eventPrompt: "Who held you?", late: false })).toBe(
			"Who held you?"
		);
		expect(promptFor({ eventPrompt: "Who held you?", late: true })).toBe(
			COPY.write.prompt.late
		);
	});
});

describe("canSend", () => {
	it("takes words or a picked feeling", () => {
		expect(canSend("  ", [])).toBe(false);
		expect(canSend("", ["heavy"])).toBe(true);
		expect(canSend("tired", [])).toBe(true);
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

	it("reads an old plain-text resource as a row with nothing to open", () => {
		expect(resourceRows(["Call a friend"])).toEqual([
			{
				a11y: "Call a friend",
				href: null,
				key: "text-0",
				kind: "text",
				name: "Call a friend",
				sub: "",
			},
		]);
		expect(resourceRows(null)).toEqual([]);
	});
});

describe("waitError", () => {
	it("offers support, not a retry, when the safeguard said no", () => {
		expect(waitError("content_policy_violation", "plus")).toEqual({
			body: COPY.wait.rejected,
			kind: "rejected",
		});
	});

	it("opens Plus for a free account at the hourly cap", () => {
		expect(waitError(LIMIT_MESSAGE, "free")).toEqual({
			body: `${LIMIT_MESSAGE} ${COPY.wait.limitMore}`,
			kind: "limit",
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

describe("holdsArrivals", () => {
	it("holds through the session's stages", () => {
		for (const screen of ["processing", "mirror", "path-selection"] as const) {
			expect(holdsArrivals(stageOf(screen))).toBe(true);
		}
	});
});
