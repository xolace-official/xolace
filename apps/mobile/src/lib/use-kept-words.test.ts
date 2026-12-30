import { afterAll, afterEach, expect, it, vi } from "vitest";
import {
	canLetGo,
	dropAllWords,
	holdWords,
	keyOf,
	wordsFor,
} from "./kept-words";
import { renderHook } from "./test/mount-hook";
import { useKeepsWords, useWordsBack } from "./use-kept-words";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const who = vi.hoisted(() => ({ userId: "user_a" as string | null }));
vi.mock("react", async (original) => {
	const { withEffectEventShim } = await import("@/lib/test/effect-event-shim");
	return withEffectEventShim(await original<typeof import("react")>());
});
vi.mock("@clerk/expo", () => ({ useAuth: () => who }));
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

it("leaves a sheet open whose words it couldn't keep for anyone", () => {
	const sheet = renderHook(() => useKeepsWords(SHEET, () => "I listen"), null);
	expect(canLetGo("route-1")).toBe(true);
	who.userId = null;
	sheet.rerender(null);
	expect(canLetGo("route-1")).toBe(false);
	sheet.unmount();
	who.userId = "user_a";
});
