import { describe, expect, it } from "vitest";
import { DRAFT } from "./dev/fixtures";
import {
	addItem,
	footerLine,
	inKit,
	kitFromDraft,
	type MakeKit,
	saveArgs,
	stepReady,
	toggleItem,
	toLookAt,
	whatsMissing,
} from "./make-model";
import { openingItem } from "./new-items";
import { editItem, keepMine, takeSuggestion } from "./wording";

const kit = kitFromDraft(DRAFT);
const AT = { now: new Date(2026, 11, 20, 15).getTime(), prompted: true };
const savedItem = (from: MakeKit, at: number) => saveArgs(from, AT).items[at];
const [, callKofi] = kit.items;
const words = (change: Partial<{ name: string; howToTell: string }>) => ({
	howToTell: callKofi?.howToTell ?? "",
	name: callKofi?.name ?? "",
	whenToUse: callKofi?.whenToUse ?? "",
	...change,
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
		const gone = editItem(kit, "call", words({ name: "Ring a friend" }));
		expect(savedItem(gone, 1)).not.toHaveProperty("keptFlags");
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

	it("says the first thing missing, and nothing once it can be saved", () => {
		expect(whatsMissing(kit)).toBeNull();
		expect(whatsMissing({ ...kit, name: " " })?.step).toBe("name");
		expect(whatsMissing({ ...kit, name: "", needs: [] })?.step).toBe("when");
	});
});
