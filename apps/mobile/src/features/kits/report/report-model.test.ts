import { describe, expect, it } from "vitest";
import {
	HURT_CHOICES,
	REPORT_CHOICES,
	refusedReport,
	reportSurface,
} from "./report-model";

// What can go wrong (#1247): something that could hurt someone filed as a report
// nobody looks at for three days, or spam filed as anything the team can't tell.

const sends = (choices: typeof REPORT_CHOICES) =>
	choices.map(({ label, sends: stored }) => [label, stored]);

describe("what's wrong with a kit", () => {
	it("is one of five, and spam is something else marked as spam", () => {
		expect(sends(REPORT_CHOICES)).toEqual([
			["It could hurt someone", "ask_what_hurts"],
			["It gives medical advice", { reason: "medical_claims" }],
			["It's about a real person", { reason: "private_info" }],
			["Selling something or spam", { reason: "something_else", spam: true }],
			["Something else", { reason: "something_else" }],
		]);
	});

	it("asks what could hurt someone, each a reason the kit comes down for at once", () => {
		expect(sends(HURT_CHOICES)).toEqual([
			["Suicide or self-harm", { reason: "self_harm" }],
			["Eating disorders", { reason: "eating_disorders" }],
			[
				"Dangerous advice: medicine, drugs, alcohol or food",
				{ reason: "dangerous_advice" },
			],
			["A child isn't safe", { reason: "child_safety" }],
		]);
	});
});

describe("a report the server answered", () => {
	it("is thanked only when it was kept, and says why otherwise", () => {
		expect(refusedReport({ ok: true })).toBeNull();
		expect(refusedReport({ code: "closed", ok: false })).toBe(
			"This kit isn't available anymore, so there's nothing to report."
		);
		expect(refusedReport({ code: "too_many", ok: false })).toBe(
			"You've reported a lot today. Try again tomorrow."
		);
		expect(refusedReport({ code: "invalid", ok: false })).toBe(
			"Couldn't send that. Try again."
		);
		expect(refusedReport(null)).toBe("Couldn't send that. Try again.");
	});
});

it("reads where it was reported from, and takes anything else for the kit's page", () => {
	expect(["shelf", "installed", "web", undefined].map(reportSurface)).toEqual([
		"shelf",
		"installed",
		"page",
		"page",
	]);
});
