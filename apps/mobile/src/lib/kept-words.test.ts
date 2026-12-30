import { afterEach, describe, expect, it, vi } from "vitest";
import {
	addWriter,
	canLetGo,
	dropAllWords,
	dropWords,
	forgetOtherAccounts,
	holdWords,
	keepWordsOf,
	keyOf,
	wordsFor,
} from "./kept-words";
import { clearAccountDeviceData } from "./storage/account-device-data";

const SHEET = "feedback";
const mine = keyOf("user_a", SHEET);

afterEach(dropAllWords);

describe("words a closed sheet held", () => {
	it("come back to the same person, in the same sheet", () => {
		holdWords(mine, "The menu froze");
		expect(wordsFor(mine)).toBe("The menu froze");
		expect(wordsFor(keyOf("user_a", "gift-code"))).toBeUndefined();
		dropWords(mine);
		expect(wordsFor(mine)).toBeUndefined();
	});

	it('go with everything else, on "Delete all my data" and account deletion', async () => {
		holdWords(mine, "The menu froze");
		await clearAccountDeviceData();
		expect(wordsFor(mine)).toBeUndefined();
	});

	it("never go to another account, and are gone once it opens a sheet", () => {
		const theirs = keyOf("user_b", SHEET);
		holdWords(mine, "The menu froze");
		expect(wordsFor(theirs)).toBeUndefined();
		forgetOtherAccounts(theirs);
		expect(wordsFor(mine)).toBeUndefined();
	});
});

describe("a sheet a tap closes", () => {
	const writer = (words: string | undefined, stays = false) => ({
		keep: () => {
			if (words !== undefined) {
				holdWords(mine, words);
			}
			return words !== undefined;
		},
		stays,
	});

	it("may go once it can keep its words, and not while it sends them", () => {
		expect(canLetGo("route-1")).toBe(false);
		const open = { ...writer("Half a sentence") };
		const gone = addWriter("route-1", () => open);
		expect(canLetGo("route-1")).toBe(true);
		open.stays = true;
		expect(canLetGo("route-1")).toBe(false);
		gone();
		expect(canLetGo("route-1")).toBe(false);
	});

	it("hands over its words, and says whether there were any", () => {
		const gone = [
			addWriter("empty", () => writer(undefined)),
			addWriter("full", () => writer("Half a sentence")),
		];
		expect(keepWordsOf(["empty", "never-a-writer"])).toBe(false);
		expect(wordsFor(mine)).toBeUndefined();
		expect(keepWordsOf(["empty", "full"])).toBe(true);
		expect(wordsFor(mine)).toBe("Half a sentence");
		for (const leave of gone) {
			leave();
		}
	});

	it("asks every sheet it closes, also after one that had words", () => {
		const second = vi.fn(() => true);
		const gone = [
			addWriter("one", () => writer("Words")),
			addWriter("two", () => ({ keep: second, stays: false })),
		];
		keepWordsOf(["one", "two"]);
		expect(second).toHaveBeenCalledOnce();
		for (const leave of gone) {
			leave();
		}
	});
});
