import { afterEach, expect, it, vi } from "vitest";
import { dropAllWords, holdWords, keyOf, wordsFor } from "./kept-words";
import { renderHook } from "./test/mount-hook";
import { useWordsBack } from "./use-kept-words";

vi.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_a" }) }));
vi.mock("expo-router", () => ({ useRoute: () => ({ key: "route-1" }) }));

const SHEET = "xolacer-edit";
const key = keyOf("user_a", SHEET);

afterEach(dropAllWords);

it("holds on to their words while the sheet still loads, for when it closes first", () => {
	holdWords(key, "I listen");
	const sheet = renderHook<boolean, string | undefined>(
		(shown: boolean) => useWordsBack<string>(SHEET, shown),
		false
	);
	expect(sheet.result()).toBe("I listen");
	expect(wordsFor(key)).toBe("I listen");
	sheet.rerender(true);
	expect(sheet.result()).toBe("I listen");
	expect(wordsFor(key)).toBeUndefined();
	sheet.unmount();
});
