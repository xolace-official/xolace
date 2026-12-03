import { describe, expect, it } from "vitest";
import {
	type ActivityEntry,
	activityLabel,
	activityView,
} from "./activity-model";

// Wednesday 2026-10-21, noon UTC.
const OCT_21 = Date.UTC(2026, 9, 21, 12);

const entry = (
	kind: ActivityEntry["kind"],
	credits: number,
	pending = false
): ActivityEntry => ({
	at: OCT_21,
	credits,
	id: `${kind}-${credits}`,
	kind,
	pending,
});

describe("activityLabel: each entry in plain words (#970)", () => {
	it.each([
		[entry("talk", -540), "Talk · −540"],
		[entry("pack", 1200), "Pack · +1,200"],
		[entry("refill", 300), "Monthly refill"],
		[entry("refill", -200), "Monthly refill"],
		[entry("packRefund", -1200), "Refund · −1,200"],
		[entry("packRefund", 0), "Refund · 0"],
		[entry("goodwill", 600), "Goodwill · +600"],
		[entry("plusStarted", 1500), "Xolace+ started · +1,500"],
		[entry("plusEnded", -1500), "Xolace+ ended · −1,500"],
		[entry("other", -10), "Adjustment · −10"],
		[entry("talk", -300, true), "Talk · in progress"],
		[entry("piece", -100), "Made a piece · −100"],
		[entry("piece", -300, true), "Making a piece"],
	])("%o reads %s", (e, label) => {
		expect(activityLabel(e)).toBe(label);
	});

	it("a kind a newer server sends reads as an adjustment", () => {
		const future = { ...entry("pack", 60), kind: "musicTrack" };
		expect(activityLabel(future as unknown as ActivityEntry)).toBe(
			"Adjustment · +60"
		);
	});
});

describe("activityView", () => {
	it("is loading until the query answers", () => {
		expect(activityView(undefined, "UTC")).toEqual({ kind: "loading" });
	});

	it("says what will show when there is nothing yet", () => {
		expect(activityView([], "UTC")).toEqual({
			kind: "empty",
			line: "Nothing yet. Talks, packs and refills will show here.",
		});
	});

	it("rows carry the label, the talk minutes and the day", () => {
		expect(
			activityView(
				[entry("talk", -540), entry("refill", 300), entry("talk", -30)],
				"UTC"
			)
		).toEqual({
			kind: "list",
			rows: [
				{
					a11y: "Talk · −540, ≈ 9 talk minutes, 21 Oct",
					id: "talk--540",
					label: "Talk · −540",
					minutes: "≈ 9 talk minutes",
					when: "21 Oct",
				},
				{
					a11y: "Monthly refill, ≈ 5 talk minutes, 21 Oct",
					id: "refill-300",
					label: "Monthly refill",
					minutes: "≈ 5 talk minutes",
					when: "21 Oct",
				},
				{
					a11y: "Talk · −30, Under a talk minute, 21 Oct",
					id: "talk--30",
					label: "Talk · −30",
					minutes: "Under a talk minute",
					when: "21 Oct",
				},
			],
		});
	});

	it("a refill that took allotted credits down shows no minutes", () => {
		const view = activityView([entry("refill", -200)], "UTC");
		expect(view.kind === "list" && view.rows[0]).toMatchObject({
			a11y: "Monthly refill, 21 Oct",
			label: "Monthly refill",
			minutes: null,
		});
	});

	it("a talk in progress has no minutes yet", () => {
		const view = activityView([entry("talk", -300, true)], "UTC");
		expect(view.kind === "list" && view.rows[0]).toMatchObject({
			label: "Talk · in progress",
			minutes: null,
		});
	});

	it("a piece shows no talk minutes and links to the piece (#997)", () => {
		const made = { ...entry("piece", -100), pieceId: "piece_1" };
		const view = activityView([made] as ActivityEntry[], "UTC");
		expect(view.kind === "list" && view.rows[0]).toEqual({
			a11y: "Made a piece · −100, 21 Oct",
			id: "piece--100",
			label: "Made a piece · −100",
			minutes: null,
			pieceId: "piece_1",
			when: "21 Oct",
		});
	});

	it("names the day in the user's timezone", () => {
		const late = { ...entry("pack", 240), at: Date.UTC(2026, 9, 22, 2) };
		const view = activityView([late], "America/New_York");
		expect(view.kind === "list" && view.rows[0].when).toBe("21 Oct");
	});
});
