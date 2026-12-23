import { describe, expect, it } from "vitest";
import { inKit, type MakeItem, type MakeKit } from "../make/make-model";
import { KIT_SUBMIT } from "./copy";
import {
	nameIsFixed,
	rewrite,
	type ShelfKit,
	shelfKit,
	takeXolaces,
	toChange,
	type Wording,
	wordsOf,
} from "./shelf-words";
import {
	consentWords,
	previewMaker,
	submitRefusal,
	whatsLeft,
} from "./submit-model";

const item = (key: string, more: Partial<MakeItem> = {}): MakeItem => ({
	draftedBy: "maker",
	from: "kit",
	howToTell: "",
	itemKey: key,
	key,
	kind: "plain",
	name: `Item ${key}`,
	picked: true,
	steps: [],
	whenToUse: "When it gets loud",
	...more,
});

const KIT: MakeKit = {
	coverKey: "ember",
	draftedForWhen: "When Kofi leaves",
	forWhen: "When Kofi leaves",
	from: "edit",
	items: [
		item("a", { name: "Call Kofi", steps: ["Ring Kofi", "Say hi"] }),
		item("b"),
		item("c", { picked: false }),
	],
	name: "Kofi's kit",
	needs: [],
	wordsChecked: false,
};

const WORDING: Wording = {
	forWhen: { xolaces: "When someone close leaves" },
	items: [
		{
			itemKey: "a",
			suggestion: {
				flags: ["names_person"],
				name: "Call someone who gets you",
				says: ["Kofi"],
				steps: ["Ring them", "Say hi"],
			},
		},
	],
	name: {},
};

const keys = (shelf: ShelfKit) => toChange(shelf).map(({ key }) => key);

describe("words only they know", () => {
	it("lists the name, the line and each item, until each is changed", () => {
		let shelf = shelfKit(KIT, WORDING);
		expect(keys(shelf)).toEqual(["name", "forWhen", "a"]);

		shelf = takeXolaces(shelf, "forWhen");
		expect(shelf.kit.forWhen).toBe("When someone close leaves");
		shelf = rewrite(shelf, "name", { name: "The missing-you kit" });
		expect(keys(shelf)).toEqual(["a"]);

		shelf = takeXolaces(shelf, "a");
		expect(keys(shelf)).toEqual([]);
		expect(shelf.kit.items[0]).toMatchObject({
			name: "Call someone who gets you",
			steps: ["Ring them", "Say hi"],
		});
	});

	it("still lists one they opened and left as it was, or that still says it", () => {
		const shelf = shelfKit(KIT, WORDING);
		const words = wordsOf(shelf, "a");
		expect(keys(rewrite(shelf, "a", words))).toContain("a");
		// The name is new; a step still names him.
		expect(
			keys(rewrite(shelf, "a", { ...words, name: "Call a friend" }))
		).toContain("a");
		expect(
			keys(
				rewrite(shelf, "a", {
					...words,
					name: "Call a friend",
					steps: ["Ring them", ""],
				})
			)
		).not.toContain("a");
		expect(keys(rewrite(shelf, "name", { name: " Kofi's kit " }))).toContain(
			"name"
		);
	});

	it("takes any change to an item Xolace couldn't point at the words of", () => {
		const shelf = shelfKit(KIT, {
			items: [{ itemKey: "b", suggestion: { flags: [], says: [] } }],
		});
		expect(keys(shelf)).toEqual(["b"]);
		const words = wordsOf(shelf, "b");
		expect(keys(rewrite(shelf, "b", words))).toEqual(["b"]);
		expect(keys(rewrite(shelf, "b", { ...words, name: "Walk" }))).toEqual([]);
	});

	it("changes who a reach out is for, theirs or Xolace's", () => {
		const reachOut = {
			...KIT,
			items: [
				item("a", { action: { kind: "reach_out", slot: "My sister Ama" } }),
			],
		};
		const shelf = shelfKit(reachOut, {
			items: [
				{
					itemKey: "a",
					suggestion: {
						action: { kind: "reach_out", slot: "Someone close" },
						flags: ["names_person"],
						says: ["my sister Ama"],
					},
				},
			],
		});
		expect(toChange(shelf)[0]).toMatchObject({
			mine: ["My sister Ama"],
			xolaces: ["Someone close"],
		});
		expect(takeXolaces(shelf, "a").kit.items[0]?.action).toEqual({
			kind: "reach_out",
			slot: "Someone close",
		});
		const words = wordsOf(shelf, "a");
		expect(keys(rewrite(shelf, "a", { ...words, note: "Any day" }))).toEqual([
			"a",
		]);
		const theirs = rewrite(shelf, "a", { ...words, slot: "A cousin" });
		expect(keys(theirs)).toEqual([]);
		expect(theirs.kit.items[0]?.action).toEqual({
			kind: "reach_out",
			slot: "A cousin",
		});
	});

	it("leaves the kit's own items and their order alone", () => {
		const shelf = takeXolaces(shelfKit(KIT, WORDING), "a");
		expect(inKit(shelf.kit).map(({ itemKey }) => itemKey)).toEqual(["a", "b"]);
	});
});

describe("sending it", () => {
	const all = { everyone: true, health: true, licence: true };
	const ready = {
		consents: all,
		firstName: "Efua",
		looking: false,
		shelf: shelfKit(KIT),
	};

	it("says what's left, and nothing once it can go", () => {
		const { left } = KIT_SUBMIT;
		expect(whatsLeft(ready)).toBeNull();
		expect(whatsLeft({ ...ready, looking: true })).toBe(left.looking);
		expect(whatsLeft({ ...ready, shelf: shelfKit(KIT, WORDING) })).toBe(
			left.words
		);
		expect(whatsLeft({ ...ready, firstName: "  " })).toBe(left.name);
		for (const one of ["everyone", "health", "licence"] as const) {
			expect(whatsLeft({ ...ready, consents: { ...all, [one]: false } })).toBe(
				left.consents
			);
		}
	});

	it("shows the credit as it will be, and none before there's a name", () => {
		expect(previewMaker("user", " Efua ", "KNUST")).toEqual({
			credit: { campus: "KNUST", firstName: "Efua", kind: "person" },
			type: "user",
		});
		expect(previewMaker("xolacer", "", null)).toEqual({ type: "xolacer" });
	});

	it("tells what stops the kit from what stops this try", () => {
		expect(submitRefusal("maker_paused")).toEqual({ blocked: "maker_paused" });
		expect(submitRefusal("age_required")).toEqual({ blocked: "age_required" });
		expect(submitRefusal("content")).toEqual({ say: KIT_SUBMIT.say.content });
		expect(submitRefusal("invalid_name")).toEqual({
			say: KIT_SUBMIT.say.invalid_name,
		});
	});
});

describe("an item of Xolace's", () => {
	const vent = (name: string, says: string[]) =>
		({
			...item("v", { kind: "vent", name }),
			suggestion: { flags: [], says },
		}) as Parameters<typeof nameIsFixed>[0];

	it("keeps its name, unless that may be what must change", () => {
		expect(nameIsFixed(vent("Vent", ["Kofi"]))).toBe(true);
		expect(nameIsFixed(vent("Vent about Kofi", ["Kofi"]))).toBe(false);
		expect(nameIsFixed(vent("Vent about Kofi", []))).toBe(false);
	});
});

describe("what a maker agrees to", () => {
	const words = (makerType: "user" | "xolacer", hasPiece = false) =>
		(["everyone", "health", "licence"] as const).map((one) =>
			consentWords(one, { hasPiece, makerType })
		);

	it("says a Xolacer's kit links to their profile, and nobody else's", () => {
		expect(words("xolacer")[0]).toBe(
			"Anyone on Xolace, and anyone with the link, will see this kit. It links to my Xolacer profile, and my profile lists it."
		);
		expect(words("user").join()).not.toContain("profile");
	});

	it("names the piece they made only when there's one in it", () => {
		expect(words("user", true)[2]).toContain("the piece I made");
		expect(words("user")[2]).not.toContain("piece");
	});
});
