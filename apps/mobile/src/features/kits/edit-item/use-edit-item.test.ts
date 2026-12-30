import { act } from "react";
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import type { KitPageItem } from "@/components/support-kit/support-kit-model";
import { canLetGo, dropAllWords, keepWordsOf } from "@/lib/kept-words";
import { fakeScreen } from "@/lib/test/fake-screen";
import { renderHook } from "@/lib/test/mount-hook";
import { useEditItem } from "./use-edit-item";
import { useEditWords } from "./use-edit-words";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const app = vi.hoisted(() => ({
	back: vi.fn(),
	correct: vi.fn(() => Promise.resolve(null)),
	page: undefined as unknown,
	screen: undefined as unknown,
}));

vi.mock("react", async (original) => {
	const { withEffectEventShim } = await import("@/lib/test/effect-event-shim");
	return withEffectEventShim(await original<typeof import("react")>());
});
vi.mock("convex/react", () => ({ useMutation: () => app.correct }));
vi.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_a" }) }));
vi.mock("expo-router", () => ({
	router: { back: app.back },
	useNavigation: () => app.screen,
	useRoute: () => ({ key: "edit-1" }),
}));
vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));
vi.mock("@/components/shared/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/haptics", () => ({ playAffirmativePress: vi.fn() }));
vi.mock("@/lib/convex/use-query-now", () => ({
	DAY_MS: 1,
	useQueryNow: () => 0,
}));
vi.mock("@/lib/convex/use-stable-query", () => ({
	useStableQuery: () => app.page,
}));

const itemSaying = (whenToUse: string) =>
	({
		howToTell: "",
		itemKey: "walk",
		kind: "plain",
		name: "A walk",
		steps: [],
		whenToUse,
	}) as unknown as KitPageItem;
const ITEM = itemSaying("When it's loud");
const WORDS = {
	howToTell: "",
	name: "A walk",
	steps: "",
	whenToUse: "When it's loud",
};

beforeEach(() => vi.clearAllMocks());
afterEach(dropAllWords);

it("closes once saved, but never the screen a tap opened meanwhile", async () => {
	const screen = fakeScreen();
	app.screen = screen;
	app.page = {
		installed: { tools: [{ itemKey: "walk", toolId: "t1" }] },
		kind: "open",
		kit: { items: [ITEM] },
	};
	const sheet = renderHook(
		() => useEditItem({ itemKey: "walk", kitId: "k1" }),
		null
	);
	screen.openOver();
	await act(async () => sheet.result().actions.save(WORDS));
	expect(app.correct).toHaveBeenCalledOnce();
	expect(app.back).not.toHaveBeenCalled();
	screen.comeBack();
	expect(app.back).toHaveBeenCalledOnce();
	sheet.unmount();
});

describe("a tapped notification", () => {
	const open = (item: KitPageItem) =>
		renderHook(
			(now: KitPageItem) =>
				useEditWords({ item: now, kitId: "k1", saving: false }),
			item
		);
	const keeps = () => keepWordsOf(["edit-1"]);

	it("keeps nothing of a form they left alone, though the item changed elsewhere", () => {
		const form = open(ITEM);
		form.rerender(itemSaying("On a bad day"));
		expect(canLetGo("edit-1")).toBe(true);
		expect(keeps()).toBe(false);
		form.unmount();
	});

	it("gives back what they typed", () => {
		const form = open(ITEM);
		act(() => form.result().setWords({ ...WORDS, name: "A slow walk" }));
		expect(canLetGo("edit-1")).toBe(true);
		expect(keeps()).toBe(true);
		form.unmount();
		const again = open(ITEM);
		expect(again.result().words.name).toBe("A slow walk");
		again.unmount();
	});

	it("leaves it open where what they typed couldn't come back", () => {
		const form = open(ITEM);
		act(() => form.result().setWords({ ...WORDS, name: "A slow walk" }));
		form.rerender(itemSaying("On a bad day"));
		expect(canLetGo("edit-1")).toBe(false);
		form.unmount();
	});
});
