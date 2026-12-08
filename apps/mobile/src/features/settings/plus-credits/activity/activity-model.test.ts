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

	it("a piece shows no detail and links to the piece (#997)", () => {
		const made = { ...entry("piece", -100), pieceId: "piece_1" };
		const view = activityView([made] as ActivityEntry[], "UTC");
		expect(view.kind === "list" && view.rows[0]).toMatchObject({
			detail: null,
			pieceId: "piece_1",
		});
	});

	it("names the day in the user's timezone", () => {
		const late = { ...entry("pack", 240), at: Date.UTC(2026, 9, 22, 2) };
		const view = activityView([late], "America/New_York");
		expect(view.kind === "list" && view.rows[0].when).toBe("21 Oct");
	});
});
