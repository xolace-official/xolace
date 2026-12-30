import { act } from "react";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { dropAllWords, keepWordsOf } from "@/lib/kept-words";
import { renderHook } from "@/lib/test/mount-hook";
import { useSetup } from "./use-setup";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const page = vi.hoisted(() => ({ saved: undefined as object | undefined }));

vi.mock("react", async (original) => {
	const { withEffectEventShim } = await import("@/lib/test/effect-event-shim");
	return withEffectEventShim(await original<typeof import("react")>());
});
vi.mock("convex/react", () => ({
	useMutation: () => () => Promise.resolve(null),
	useQuery: () => page.saved,
}));
vi.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_a" }) }));
vi.mock("expo-file-system", () => ({ File: class {}, UploadType: {} }));
vi.mock("expo-image-picker", () => ({ launchImageLibraryAsync: vi.fn() }));
vi.mock("expo-router", () => ({
	useNavigation: () => ({ isFocused: () => true }),
	useRoute: () => ({ key: "xolacer-edit-1" }),
}));
vi.mock("@/components/shared/back-button", () => ({ goBack: vi.fn() }));
vi.mock("@/components/shared/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/haptics", () => ({
	playAffirmativePress: vi.fn(),
	playSoftPress: vi.fn(),
}));

const SAVED = {
	bio: "I listen.",
	displayName: "Ash",
	photoUrl: "https://example.com/ash.jpg",
	specialties: ["grief"],
};
type Page = ReturnType<typeof open>;
const open = () => renderHook(() => useSetup(), null);
const draftOf = (sheet: Page) => {
	const { state } = sheet.result();
	return state.phase === "ready" ? state.draft : undefined;
};
const tapOver = (sheet: Page) => {
	const kept = keepWordsOf(["xolacer-edit-1"]);
	sheet.unmount();
	return kept;
};

beforeEach(() => {
	page.saved = SAVED;
});
afterEach(dropAllWords);

it("gives back what they changed, and nothing newer than that is undone", () => {
	const sheet = open();
	act(() => {
		sheet.result().actions.setBio("I listen, slowly.");
		// Typed and put back: not theirs to keep.
		sheet.result().actions.setName("Ash");
	});
	expect(tapOver(sheet)).toBe(true);

	// Meanwhile, on another phone.
	page.saved = { ...SAVED, displayName: "Ashe", specialties: ["loneliness"] };
	const again = open();
	expect(draftOf(again)).toMatchObject({
		bio: "I listen, slowly.",
		displayName: "Ashe",
		specialties: ["loneliness"],
	});
	again.unmount();
});

const MINE = {
	bio: "I listen, slowly.",
	displayName: "Ash T.",
	specialties: ["grief", "loneliness"],
};
it.each([
	{ bio: "Newer." },
	{ displayName: "Ashe" },
	{ specialties: ["work"] },
])("drops only what has been saved again since: %o", (newer) => {
	const sheet = open();
	act(() => {
		sheet.result().actions.setBio(MINE.bio);
		sheet.result().actions.setName(MINE.displayName);
		sheet.result().actions.toggleSpecialty("loneliness");
	});
	tapOver(sheet);
	page.saved = { ...SAVED, ...newer };
	const again = open();
	expect(draftOf(again)).toMatchObject({ ...MINE, ...newer });
	again.unmount();
});

it("has them once the page has loaded", () => {
	const sheet = open();
	act(() => sheet.result().actions.setBio("I listen, slowly."));
	tapOver(sheet);
	page.saved = undefined;
	const again = open();
	expect(draftOf(again)).toBeUndefined();
	page.saved = SAVED;
	again.rerender(null);
	expect(draftOf(again)?.bio).toBe("I listen, slowly.");
	again.unmount();
});

it("keeps nothing of what was saved, spaces at the end aside", () => {
	const sheet = open();
	act(() => sheet.result().actions.setBio("I listen, slowly. "));
	page.saved = { ...SAVED, bio: "I listen, slowly." };
	sheet.rerender(null);
	expect(tapOver(sheet)).toBe(false);
});
