/**
 * Failure modes: the line under the Reflect card invites someone to a person who can't be asked,
 * or says somebody is here when they aren't.
 */
import type { Id } from "@xolace/backend/dataModel";
import { describe, expect, it } from "vitest";
import { type Directory, mayAsk, xolacersView } from "./xolacers-model";

type Listed = Directory["xolacers"][number];

const listed = (name: string, fields: Partial<Listed> = {}): Listed => ({
	ask: { state: "can" },
	atCapacity: false,
	bio: "",
	displayName: name,
	present: false,
	ratingCount: 0,
	specialties: [],
	xolacerProfileId: name as Id<"emotional_profiles">,
	xolacerSince: 0,
	...fields,
});
const roster = (
	xolacers: Listed[],
	askAnyone: Directory["askAnyone"] = null
): Directory => ({ askAnyone, hasPlus: false, xolacers });
const names = (directory: Directory, reachable = true) =>
	xolacersView(directory, reachable)?.faces.map(({ name }) => name);

describe("xolacersView", () => {
	it("shows three faces at most, whoever is here first, and counts all who are", () => {
		const view = xolacersView(
			roster([
				listed("Wren"),
				listed("Ash", { present: true }),
				listed("River", { present: true }),
				listed("Sage", { present: true }),
				listed("Kojo", { present: true }),
			]),
			true
		);
		expect(view?.faces.map(({ name }) => name)).toEqual([
			"Ash",
			"River",
			"Sage",
		]);
		expect(view?.here).toBe(4);
	});

	it("leaves out who wouldn't take a request now", () => {
		const view = roster([
			listed("Full", { ask: { state: "not_taking" }, present: true }),
			listed("Asked", { ask: { state: "requested" }, present: true }),
			listed("Talking", { ask: { state: "accepted" }, present: true }),
			listed("Unanswered", { ask: { state: "expired" } }),
		]);
		expect(names(view)).toEqual(["Unanswered"]);
		expect(xolacersView(view, true)?.here).toBe(0);
	});

	it("is nothing when nobody can be asked, or they can't ask anyone", () => {
		expect(xolacersView(roster([]), true)).toBeNull();
		expect(
			xolacersView(roster([listed("Ash")], { state: "banned" }), true)
		).toBeNull();
	});

	it("says nobody is here while Xolace can't be reached", () => {
		const view = roster([listed("Ash", { present: true })]);
		expect(xolacersView(view, false)).toMatchObject({ here: 0 });
		expect(names(view, false)).toEqual(["Ash"]);
	});
});

describe("mayAsk", () => {
	it("waits for both answers", () => {
		expect(mayAsk(undefined, "adult")).toBeUndefined();
		expect(mayAsk({ live: true }, undefined)).toBeUndefined();
	});

	it("is off for under 18s, a ban, and where chat isn't live", () => {
		expect(mayAsk({ live: true }, "13_17")).toBe(false);
		expect(mayAsk({ live: true }, "under_13")).toBe(false);
		expect(mayAsk({ banned: true, live: true }, "adult")).toBe(false);
		expect(mayAsk({ live: false }, undefined)).toBe(false);
	});

	it("lets in an adult, and someone whose age is asked as they tap", () => {
		expect(mayAsk({ live: true }, "adult")).toBe(true);
		expect(mayAsk({ live: true }, "unknown")).toBe(true);
	});
});
