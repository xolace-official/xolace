import type { Id } from "@xolace/backend/dataModel";
import { describe, expect, it } from "vitest";
import { MAKE_KIT } from "./copy";
import { DRAFT } from "./dev/fixtures";
import { kitFromEditing, versionArgs } from "./edit-kit";
import {
	addItem,
	type FlaggedItem,
	footerLine,
	inKit,
	kitFromDraft,
	lineToCheck,
	type MakeItem,
	type MakeKit,
	overviewLine,
	saveArgs,
	stepReady,
	toggleItem,
	toLookAt,
	whatsMissing,
	wordsLine,
} from "./make-model";
import { openingItem, ownItem } from "./new-items";
import { changedWords, editItem, keepMine, takeSuggestion } from "./wording";

const kit = kitFromDraft(DRAFT);
const AT = {
	from: "tools" as const,
	now: new Date(2026, 11, 20, 15).getTime(),
	prompted: true,
};
const savedItem = (from: MakeKit, at: number) => saveArgs(from, AT).items[at];
const [, callKofi] = kit.items;
const words = (change: Partial<{ name: string; howToTell: string }>) => ({
	howToTell: callKofi?.howToTell ?? "",
	name: callKofi?.name ?? "",
	whenToUse: callKofi?.whenToUse ?? "",
	...change,
});

const withCall = (change: Partial<MakeItem>): MakeKit => ({
	...kit,
	items: kit.items.map((i) => (i.key === "call" ? { ...i, ...change } : i)),
});

const filled = (count: number): MakeKit =>
	Array.from({ length: count - inKit(kit).length }, (_, i) => i).reduce(
		(made, i) =>
			addItem(made, { ...openingItem("vent"), key: `v${i}` }) ?? made,
		kit
	);

describe("how many items a kit takes", () => {
	it("asks for more below 3, and lets the step go on from 3", () => {
		const two = toggleItem(kit, "walk") as MakeKit;
		expect(footerLine(two)).toBe("Add 1 more to continue");
		expect(stepReady(two, "pick")).toBe(false);
		expect(footerLine(kit)).toBe("3 in your kit");
		expect(stepReady(kit, "pick")).toBe(true);
	});

	it("takes no ninth, picked or new, but still lets one go", () => {
		const full = filled(8);
		expect(inKit(full)).toHaveLength(8);
		expect(toggleItem(full, "tea")).toBeNull();
		expect(addItem(full, { ...openingItem("vent"), key: "x" })).toBeNull();
		expect(inKit(toggleItem(full, "walk") as MakeKit)).toHaveLength(7);
	});
});

describe("Xolace's wording", () => {
	it("Use Xolace's takes its words and a reach out slot, and clears the flag", () => {
		const taken = takeSuggestion(kit, "call");
		expect(toLookAt(taken).map((i) => i.key)).toEqual(["breaths"]);
		expect(savedItem(taken, 1)).toEqual({
			action: { kind: "reach_out", slot: "someone who makes you laugh" },
			draftedBy: "xolace",
			howToTell: "I've laughed at least once",
			kind: "plain",
			name: "Call someone who makes you laugh",
			steps: [],
			whenToUse: "When I'm stuck in my own head",
		});
	});

	it("Keep mine records what the words still say, and so does saving without answering", () => {
		const kept = keepMine(kit, "call");
		expect(toLookAt(kept).map((i) => i.key)).toEqual(["breaths"]);
		expect(savedItem(kept, 1)).toMatchObject({
			draftedBy: "maker",
			keptFlags: ["names_person"],
			name: "Call Kofi",
		});
		expect(savedItem(kept, 2)).toMatchObject({
			keptFlags: ["names_condition"],
		});
	});

	it("their own edit clears a flag only once what it flagged is gone", () => {
		const still = editItem(kit, "call", words({ name: "Ring Kofi after tea" }));
		expect(savedItem(still, 1)).toMatchObject({ keptFlags: ["names_person"] });
		const elsewhere = editItem(kit, "call", words({ howToTell: "I laughed" }));
		expect(savedItem(elsewhere, 1)).toMatchObject({
			keptFlags: ["names_person"],
		});
		const gone = editItem(
			still,
			"call",
			words({ name: "Ring a pal after tea" })
		);
		expect(savedItem(gone, 1)).not.toHaveProperty("keptFlags");
	});

	it("keeps a short name's flag through an edit elsewhere, and isn't fooled by a longer word", () => {
		const sam = withCall({
			name: "Call Sam",
			suggestion: {
				flags: ["names_person"],
				name: "Call someone",
				says: ["Sam"],
			},
		});
		const edit = (name: string) =>
			savedItem(
				editItem(sam, "call", words({ howToTell: "I laughed", name })),
				1
			);
		expect(edit("Call Sam")).toHaveProperty("keptFlags");
		expect(edit("Sam's voice notes")).toHaveProperty("keptFlags");
		expect(edit("Do the same walk")).not.toHaveProperty("keptFlags");
	});

	it("keeps a flag that came with no new words, or with words that left it in", () => {
		const none = withCall({
			suggestion: { flags: ["names_person"], says: [] },
		});
		const edited = editItem(none, "call", words({ howToTell: "I laughed" }));
		expect(savedItem(edited, 1)).toHaveProperty("keptFlags");

		const left = withCall({ whenToUse: "When Kofi is up" });
		const taken = takeSuggestion(left, "call");
		expect(toLookAt(taken)[0]).toMatchObject({
			key: "call",
			name: "Call someone who makes you laugh",
			suggestion: { flags: ["names_person"], says: ["Kofi"] },
		});
		expect(changedWords(toLookAt(taken)[0] as FlaggedItem)).toEqual({
			mine: ["When Kofi is up"],
			xolaces: [],
		});
	});

	it("says every item makes sense only when Xolace looked at them all", () => {
		const tidy = takeSuggestion(takeSuggestion(kit, "call"), "breaths");
		const { tidy: allGood, unread } = MAKE_KIT.overview.words;
		expect(wordsLine(tidy)).toBe(allGood);
		expect(wordsLine(editItem(tidy, "walk", words({ name: "Call Ama" })))).toBe(
			unread
		);
		const own = ownItem(words({ name: "Call Ama" }));
		expect(wordsLine(addItem(tidy, { ...own, key: "own" }) as MakeKit)).toBe(
			unread
		);
	});
});

describe("the other ways in (#1239)", () => {
	const [walk, call] = DRAFT.draft.items;
	const breathing = {
		contentKey: "slow_exhale",
		draftedBy: "xolace" as const,
		howToTell: "",
		key: "x1",
		kind: "exercise" as const,
		name: "Slow exhale",
		picked: true,
		steps: [],
		whenToUse: "When you can't sleep",
	};

	it("from scratch, lists what Xolace put in apart from their own, with a way to tell it worked", () => {
		const scratch = kitFromDraft(
			{
				...DRAFT,
				draft: { ...DRAFT.draft, items: [walk, breathing] as MakeItem[] },
			},
			"scratch"
		);
		expect(scratch.items.map((i) => i.from)).toEqual(["yours", "xolace"]);
		expect(saveArgs(scratch, { ...AT, from: "scratch" })).toMatchObject({
			from: "scratch",
			items: [{}, { howToTell: MAKE_KIT.defaults.exercise.howToTell }],
		});
	});

	it("a remix saves which kit it came from, each item's key there, and a timer it started with", () => {
		const timed = {
			...call,
			action: { kind: "timer", minutes: 10 },
		} as MakeItem;
		const remix = kitFromDraft(
			{ ...DRAFT, draft: { ...DRAFT.draft, items: [timed] } },
			"remix"
		);
		expect(remix.items[0]?.from).toBe("kit");
		const reworded = editItem(remix, "call", words({ name: "Ring a pal" }));
		expect(
			saveArgs(reworded, { ...AT, from: "remix", remixOfKitId: "kit_1" })
		).toMatchObject({
			from: "remix",
			items: [
				{
					action: { kind: "timer", minutes: 10 },
					itemKey: "call",
					name: "Ring a pal",
				},
			],
			remixOfKitId: "kit_1",
		});
	});

	it("a note is saved with its item, and leaves who drafted the words as it was", () => {
		const taken = takeSuggestion(kit, "call");
		const same = taken.items[1] as MakeItem;
		const noted = editItem(taken, "call", { ...same, note: " It helped me " });
		expect(savedItem(noted, 1)).toMatchObject({
			draftedBy: "xolace",
			note: "It helped me",
		});
		expect(wordsLine(takeSuggestion(noted, "breaths"))).toBe(
			MAKE_KIT.overview.words.unread
		);
		const cleared = editItem(noted, "call", { ...same, note: "  " });
		expect(savedItem(cleared, 1)).not.toHaveProperty("note");
	});
});

describe("the crisis check before saving (#1239)", () => {
	it("is for a line they wrote since the draft, whichever way they started", () => {
		for (const from of ["tools", "scratch", "remix"] as const) {
			const made = kitFromDraft(DRAFT, from);
			expect(lineToCheck(made)).toBe(false);
			expect(lineToCheck({ ...made, forWhen: `${made.forWhen} ` })).toBe(false);
			expect(lineToCheck({ ...made, forWhen: "When it's too much" })).toBe(
				true
			);
		}
	});
});

describe("saving", () => {
	it("sends only what's in the kit, with today starting at their midnight", () => {
		const args = saveArgs(kit, AT);
		expect(args.items.map((i) => i.name)).toEqual([
			"Walk the long way round",
			"Call Kofi",
			"Three slow breaths",
		]);
		expect(args).toMatchObject({
			from: "tools",
			prompted: true,
			todayStartsAt: new Date(2026, 11, 20).getTime(),
		});
	});

	it("names the tool each item came from, and none for one written here", () => {
		const toolId = "tool_1" as NonNullable<MakeItem["toolId"]>;
		const drafted = withCall({ toolId });
		expect(savedItem(drafted, 1)).toHaveProperty("toolId", toolId);
		expect(savedItem(takeSuggestion(drafted, "call"), 1)).toHaveProperty(
			"toolId",
			toolId
		);
		const own = ownItem(words({ name: "Make tea" }));
		const added = addItem(drafted, { ...own, key: "own" }) as MakeKit;
		expect(saveArgs(added, AT).items.at(-1)).not.toHaveProperty("toolId");
	});

	it("says the first thing missing, and nothing once it can be saved", () => {
		expect(whatsMissing(kit)).toBeNull();
		expect(whatsMissing({ ...kit, name: " " })?.step).toBe("name");
		expect(whatsMissing({ ...kit, name: "", needs: [] })?.step).toBe("when");
	});
});

describe("changing a kit they made (#1243)", () => {
	const item = (name: string, more: Partial<MakeItem> = {}) => ({
		draftedBy: "maker" as const,
		howToTell: "",
		key: name,
		kind: "plain" as const,
		name,
		picked: true,
		steps: [],
		whenToUse: "When it's loud",
		...more,
	});
	const editing = kitFromEditing({
		coverKey: "ember",
		forWhen: "Exam week",
		items: [
			item("Walk", { itemKey: "k1" }),
			item("Call home", { itemKey: "k2" }),
			item("Make tea", { itemKey: "k3" }),
			item("Stretch", { picked: false }),
		],
		name: "Exam night",
		versionId: "version_1" as Id<"kit_versions">,
	});

	it("keeps each item's key through an edit, so people's copies can follow it", () => {
		const reworded = editItem(editing, "Walk", {
			howToTell: "",
			name: "Walk further",
			whenToUse: "When it's loud",
		});
		const swapped = toggleItem(
			toggleItem(reworded, "Make tea") as MakeKit,
			"Stretch"
		) as MakeKit;
		const args = versionArgs(swapped, "kit_1");
		expect(args.items).toEqual([
			expect.objectContaining({
				itemKey: "k1",
				name: "Walk further",
			}),
			expect.objectContaining({ itemKey: "k2", name: "Call home" }),
			expect.objectContaining({ name: "Stretch" }),
		]);
		expect(args.items.at(-1)).not.toHaveProperty("itemKey");
		expect(args).toMatchObject({
			kitId: "kit_1",
			name: "Exam night",
			versionId: "version_1",
		});
	});

	it("can be saved without needs, which aren't theirs to change", () => {
		expect(whatsMissing(editing)).toBeNull();
		expect(whatsMissing({ ...editing, forWhen: " " })?.step).toBe("when");
		expect(lineToCheck(editing)).toBe(false);
	});

	it("says a shelf kit's changes reach others by review, not by sending the link", () => {
		const { undrafted, words: said } = MAKE_KIT.overview;
		expect(overviewLine(editing)).toBe(undrafted.edit);
		expect(wordsLine(editing)).toBe(said.edit);
		const listed: MakeKit = { ...editing, onShelf: true };
		expect(overviewLine(listed)).toBe(undrafted.editOnShelf);
		expect(wordsLine(listed)).toBe(said.editOnShelf);
		// Delisted, there's no version on the shelf for anyone to keep (#1247).
		const delisted: MakeKit = { ...listed, delisted: true };
		expect(overviewLine(delisted)).toBe(undrafted.editDelisted);
		expect(wordsLine(delisted)).toBe(said.editOnShelf);
	});
});
