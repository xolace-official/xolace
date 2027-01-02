/**
 * Today's card says a draft is waiting. Failure mode: the card isn't told, so words
 * someone left in Reflect look lost.
 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";
import { renderHook } from "@/lib/test/mount-hook";
import { useTodayData } from "./use-today";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

vi.mock("convex/react", () => ({ useQuery: () => undefined }));
vi.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_1" }) }));
vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));
vi.mock("expo-router", () => ({ router: {} }));
vi.mock("react-native", () => ({
	AppState: { addEventListener: () => ({ remove: () => undefined }) },
	Platform: { OS: "ios" },
}));
vi.mock("@/context/session-mode-context", () => ({
	useSessionMode: () => ({ isNight: false }),
}));
vi.mock("@/features/purchases/use-paywall", () => ({ usePaywall: {} }));
vi.mock("@/lib/day-clock", () => ({
	useLocalNow: () => new Date(2026, 5, 10, 14),
}));
vi.mock("@/lib/haptics", () => ({ playSoftPress: vi.fn() }));
vi.mock("@/lib/profile-summary", () => ({ useProfileSummary: () => null }));
vi.mock("@/lib/use-push-once", () => ({ usePushOnce: () => vi.fn() }));
vi.mock("./finding/use-finding", () => ({ useFinding: () => ({}) }));
vi.mock("./kept/use-kept-question", () => ({ useKeptQuestion: () => ({}) }));
vi.mock("./rekindle/use-rekindle", () => ({ useRekindle: () => ({}) }));
vi.mock("./use-today-actions", () => ({ useTodayActions: () => ({}) }));
vi.mock("./xolacers/use-xolacers", () => ({ useXolacers: () => ({}) }));
vi.mock("./use-today-modules", () => ({
	useLowerModules: () => ({}),
	useModules: () => ({ plusLine: {} }),
}));

const DRAFT = "xolace-reflect-draft";

beforeEach(async () => {
	vi.useFakeTimers({ now: new Date(2026, 5, 10, 14) });
	await zustandJSONStorage.removeItem(DRAFT);
});
afterEach(() => {
	vi.useRealTimers();
});

it.each([true, false])("tells the card about a draft (%o)", async (kept) => {
	if (kept) {
		const draft = { savedAt: Date.now(), text: "long day", userId: "user_1" };
		await zustandJSONStorage.setItem(DRAFT, JSON.stringify(draft));
	}
	const today = renderHook(() => useTodayData(), undefined);
	expect(today.result().state.card.draftWaiting).toBe(kept);
	today.unmount();
});
