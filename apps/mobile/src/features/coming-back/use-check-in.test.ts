/**
 * A second Telegram link while the check-in is open (#1112). Failure mode:
 * the router reuses the open screen and only swaps its params, and a latch
 * kept the first card's answer, so the second card opened on the wrong step.
 */
import type { Id } from "@xolace/backend/dataModel";
import { getFunctionName } from "convex/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import type { CheckInAnswer, WaitingCard } from "./coming-back-model";
import { useCheckInData } from "./use-check-in";

const backend = vi.hoisted(() => ({
	answered: {} as Record<string, unknown>,
	params: {} as Record<string, string>,
}));

vi.mock("convex/react", () => ({
	useMutation: () => vi.fn(() => Promise.resolve(null)),
	useQuery: (ref: never, args: { cardId?: string } | "skip") => {
		if (args === "skip") {
			return;
		}
		return getFunctionName(ref) === "followUps/waiting:getAnswered"
			? backend.answered[args.cardId ?? ""]
			: undefined;
	},
}));
vi.mock("expo-router", () => ({
	router: {
		back: vi.fn(),
		canGoBack: () => true,
		dismissTo: vi.fn(),
		navigate: vi.fn(),
		push: vi.fn(),
		replace: vi.fn(),
	},
	useLocalSearchParams: () => backend.params,
}));
vi.mock("posthog-react-native", () => ({
	usePostHog: () => ({ capture: vi.fn() }),
}));
vi.mock("@/components/shared/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/haptics", () => ({
	playAffirmativePress: vi.fn(),
	playErrorNotice: vi.fn(),
}));
vi.mock("@/lib/convex/use-full-context", () => ({
	useFullContext: () => null,
	useLocalDay: () => "2026-12-14",
}));
vi.mock("@/lib/motion/use-effective-reduced-motion", () => ({
	useEffectiveReducedMotion: () => false,
}));
vi.mock("@/store/store", () => ({
	useAppStore: (pick: (s: { noteRatingsSignal: () => void }) => unknown) =>
		pick({ noteRatingsSignal: vi.fn() }),
}));

const card = (id: string): WaitingCard => ({
	_id: id as Id<"follow_up_cards">,
	cardText: "How are things feeling with Jade since?",
	createdAt: Date.UTC(2026, 11, 13, 21),
	escalationDerived: false,
	shown: false,
	tier: "standard",
});
const BETTER: CheckInAnswer = {
	answer: "better",
	label: "Better",
	response: "lighter",
};
const HARDER: CheckInAnswer = {
	answer: "harder",
	label: "Harder",
	response: "heavier",
};

/** Telegram's link: the card answered there, opened on its next step. */
const openLink = (cardId: string) => {
	backend.params = { answered: "1", cardId };
};

describe("useCheckInData", () => {
	afterEach(() => {
		backend.answered = {};
		backend.params = {};
	});

	it("opens a second answered card on its own answer's step", () => {
		openLink("card_a");
		backend.answered.card_a = { answer: BETTER, card: card("card_a") };
		const hook = renderHook(() => useCheckInData(), undefined);
		expect(hook.result().state.picked).toBe("lighter");

		// The second link lands on the open screen; its card loads after.
		openLink("card_b");
		hook.rerender(undefined);
		expect(hook.result().state.loading).toBe(true);
		backend.answered.card_b = { answer: HARDER, card: card("card_b") };
		hook.rerender(undefined);

		const { state } = hook.result();
		expect(state.card?._id).toBe("card_b");
		expect(state.picked).toBe("heavier");
		expect(state.chosen).toEqual(HARDER);
		// The same card again doesn't re-apply over what's on screen.
		hook.rerender(undefined);
		expect(hook.result().state.chosen).toEqual(HARDER);
		hook.unmount();
	});
});
