import { act } from "react";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { fakeScreen } from "@/lib/test/fake-screen";
import { renderHook } from "@/lib/test/mount-hook";
import { BLANK_KIT } from "./make-model";
import { useMakeKit } from "./use-make-kit";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const app = vi.hoisted(() => ({
	dismissTo: vi.fn(),
	saveKit: vi.fn<() => Promise<unknown>>(),
	screen: undefined as unknown,
}));

vi.mock("convex/react", () => ({
	useAction: () => () => Promise.resolve({ crisis: false }),
	useQuery: () => [],
}));
vi.mock("react-native", () => ({ Keyboard: { dismiss: vi.fn() } }));
vi.mock("expo-router", () => ({
	router: { dismissTo: app.dismissTo },
	useNavigation: () => app.screen,
}));
vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));
vi.mock("@/components/shared/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/haptics", () => ({
	playAffirmativePress: vi.fn(),
	playSoftPress: vi.fn(),
}));
vi.mock("../share/use-share-kit", () => ({ useShareKit: () => ({}) }));
vi.mock("./use-draft", () => ({
	useDraft: () => ({ kit: BLANK_KIT, phase: "making", setCare: vi.fn() }),
}));
vi.mock("./use-save-kit", () => ({ useSaveKit: () => app.saveKit }));

beforeEach(() => vi.clearAllMocks());

it.each([
	["made", { kitId: "k1", offerShare: false }, "/kits/make"],
	[
		"changed",
		null,
		{ params: { from: "installed", kitId: "k1" }, pathname: "/kits/[kitId]" },
	],
])(
	"a kit that is %s leaves for its page only once in front",
	async (_, saved, to) => {
		const screen = fakeScreen();
		app.screen = {
			...screen,
			getState: () => ({ routes: [{ name: "kits/make" }] }),
		};
		app.saveKit.mockResolvedValue({ ok: true, saved });
		const maker = renderHook(
			() => useMakeKit({ from: "edit", kitId: "k1", prompted: false }),
			null
		);
		screen.openOver();
		await act(async () => maker.result().actions.save());
		expect(app.saveKit).toHaveBeenCalledOnce();
		expect(app.dismissTo).not.toHaveBeenCalled();
		act(() => screen.comeBack());
		expect(app.dismissTo).toHaveBeenCalledExactlyOnceWith(to);
		maker.unmount();
	}
);
