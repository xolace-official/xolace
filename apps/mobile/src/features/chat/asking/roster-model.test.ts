import type { Id } from "@xolace/backend/dataModel";
import { expect, it } from "vitest";
import type { Directory } from "./ask-model";
import { type RosterInput, rosterOf } from "./roster-model";

type Card = Directory["xolacers"][number];
const NOW = 1_800_000_000_000;
const card = (name: string, around: Partial<Card> = {}): Card => ({
	ask: { state: "can" },
	atCapacity: false,
	bio: `${name} listens.`,
	displayName: name,
	present: false,
	ratingCount: 0,
	specialties: ["anxiety"],
	xolacerProfileId: name as Id<"emotional_profiles">,
	xolacerSince: NOW,
	...around,
});
const roster = (xolacers: Card[], around: Partial<RosterInput> = {}) =>
	rosterOf({
		directory: { askAnyone: null, hasPlus: false, xolacers },
		filter: null,
		now: NOW,
		offline: false,
		wereHere: new Set(),
		...around,
	});
const names = ({ cards }: ReturnType<typeof roster>) =>
	cards.map(({ name }) => name);

it("puts first who was here as it opened, and moves nobody after that", () => {
	const wereHere = new Set(["Sol"]);
	const xolacers = [card("Ash", { present: true }), card("Sol")];
	expect(names(roster(xolacers, { wereHere }))).toEqual(["Sol", "Ash"]);
});

it("shows only who listens to what they chose, with the way back to everyone", () => {
	const xolacers = [card("Ash", { specialties: ["grief"] }), card("Sol")];
	const chosen = roster(xolacers, { filter: "grief" });
	expect(names(chosen)).toEqual(["Ash"]);
	expect(chosen.chips.map(({ slug }) => slug)).toEqual([
		null,
		"anxiety",
		"grief",
	]);
	// A link to something nobody listens to can still be undone.
	const nobody = roster([card("Sol")], { filter: "grief" });
	expect(names(nobody)).toEqual([]);
	expect(nobody.chips.map(({ slug }) => slug)).toContain(null);
});

it("reads a card as one thing, with why they can't be asked", () => {
	const [sol] = roster([
		card("Sol", {
			ask: { state: "left" },
			rating: 4.8,
			ratingCount: 3,
			specialties: ["grief", "anxiety"],
		}),
	]).cards;
	expect(sol?.spoken).toBe(
		"Sol, Replies within a day, Rated 4.8 out of 5 across 3 conversations. Your chat can't be opened again. Grief, Anxiety. Sol listens."
	);
});

it("shows nothing that may be out of date while Xolace can't be reached", () => {
	const { cards, refusal } = rosterOf({
		directory: {
			askAnyone: { max: 3, state: "seeker_limit" },
			hasPlus: false,
			xolacers: [
				card("Sol", {
					ask: { state: "left" },
					atCapacity: true,
					present: true,
				}),
			],
		},
		filter: null,
		now: NOW,
		offline: true,
		wereHere: new Set(),
	});
	expect(refusal).toBeUndefined();
	expect(cards[0]).toMatchObject({
		caption: undefined,
		here: false,
		muted: false,
		presence: undefined,
	});
});

it("leads to what they wait for, but not from over what they are writing", () => {
	const top = (writing: boolean) =>
		rosterOf({
			directory: {
				askAnyone: { max: 2, state: "pending_limit" },
				hasPlus: false,
				xolacers: [],
			},
			filter: null,
			now: NOW,
			offline: false,
			wereHere: new Set(),
			writing,
		}).refusal;
	expect(top(false)?.way).toBe("requests");
	expect(top(true)).toMatchObject({
		title: "You're waiting on 2 Xolacers",
		way: undefined,
	});
});
