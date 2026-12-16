/**
 * A second Telegram link while the check-in is open (#1112). Failure mode:
 * the router reuses the open screen and only swaps its params, and a latch
 * kept the first card's answer, so the second card opened on the wrong step.
 * And Talk after an answer the server turned away (#1108): the card was
 * answered elsewhere first, so Talk mustn't carry the check-in as this one.
 */
import type { Id } from "@xolace/backend/dataModel";
import { getFunctionName } from "convex/server";
import { router } from "expo-router";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "@/components/shared/toast";
import { renderHook } from "@/lib/test/mount-hook";
import type { CheckInAnswer, WaitingCard } from "./coming-back-model";
import { NEXT_STEP } from "./copy";
import { useCheckInData } from "./use-check-in";

const backend = vi.hoisted(() => ({
	answered: {} as Record<string, unknown>,
	outcome: "accepted" as string,
	params: {} as Record<string, string>,
}));

vi.mock("convex/react", () => ({
	useMutation: () => vi.fn(() => Promise.resolve(backend.outcome)),
	useQuery: (ref: never, args: { cardId?: string } | "skip") => {
		if (args === "skip") {
			return;
		}
		const name = getFunctionName(ref);
		if (name === "followUps/waiting:getAnswered") {
			return backend.answered[args.cardId ?? ""];
		}
		// A card from You's Follow-ups with no anchor: its mirror's answers.
		return name === "followUps/waiting:getAnchor" ? null : undefined;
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
}));
vi.mock("@/lib/convex/use-query-now", () => ({
	HOUR_MS: 3_600_000,
	useQueryNow: () => Date.UTC(2026, 11, 14, 12),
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
		backend.outcome = "accepted";
		backend.params = {};
		vi.clearAllMocks();
	});

	/** A card opened from You's Follow-ups, answered Harder, then Talk. */
	const talkAfterHarder = async () => {
		backend.params = { cardId: "card_c", tier: "standard" };
		const hook = renderHook(() => useCheckInData(), undefined);
		act(() => {
			hook.result().actions.pick(HARDER);
		});
		await act(() => hook.result().actions.talk());
		hook.unmount();
	};

	it("carries the check-in into Talk once its answer is the card's", async () => {
		await talkAfterHarder();

		expect(router.navigate).toHaveBeenCalledWith({
			params: { checkIn: "card_c" },
			pathname: "/talk",
		});
		expect(toast).not.toHaveBeenCalled();
	});

	it("starts Talk fresh, saying so, when the card was answered elsewhere first", async () => {
		backend.outcome = "already_resolved";
		await talkAfterHarder();

		expect(router.navigate).toHaveBeenCalledWith("/talk");
		expect(toast).toHaveBeenCalledWith(NEXT_STEP.talk.unsaved);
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
