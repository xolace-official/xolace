/**
 * A second Telegram link while the check-in is open (#1112). Failure mode:
 * the router reuses the open screen and only swaps its params, and a latch
 * kept the first card's answer, so the second card opened on the wrong step.
 * And Talk after an answer the server turned away (#1108): the card was
 * answered elsewhere first, so Talk mustn't carry the check-in as this one.
 * And an event check-in's card from its push (#1249): Checking in, and a
 * moment's Don't check in about this.
 * And a kit item offered (#1251): it counts once shown, and leaving without
 * taking it passes on it, once.
 */
import type { Id } from "@xolace/backend/dataModel";
import { getFunctionName } from "convex/server";
import { router } from "expo-router";
import { act } from "react";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "@/components/shared/toast";
import { FIXTURE_KIT_OFFER } from "@/lib/kit-offer/fixture-kit-offer";
import { offerHref } from "@/lib/kit-offer/kit-offer";
import { renderHook } from "@/lib/test/mount-hook";
import type { CheckInAnswer, WaitingCard } from "./coming-back-model";
import { CHECK_IN, NEXT_STEP } from "./copy";
import { useCheckInData } from "./use-check-in";

// Files in a worker share loaded modules, which keep the mocks they loaded with:
// `useKitOffer` is mounted by two of them, so each starts from none and leaves none.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const backend = vi.hoisted(() => ({
	answered: {} as Record<string, unknown>,
	called: [] as [string, unknown][],
	nextStep: undefined as unknown,
	outcome: "accepted" as unknown,
	params: {} as Record<string, string>,
	/** Whether the server lets a kit item stand as it's shown. */
	stands: true,
	/** The waiting cards, newest first. */
	waiting: [] as WaitingCard[],
}));

vi.mock("convex/react", () => ({
	useMutation: (ref: never) => (args: unknown) => {
		backend.called.push([getFunctionName(ref), args]);
		return Promise.resolve(
			getFunctionName(ref) === "kits/experimentCard:shown"
				? backend.stands
				: backend.outcome
		);
	},
	useQuery: (ref: never, args: { cardId?: string } | "skip") => {
		if (args === "skip") {
			return;
		}
		const name = getFunctionName(ref);
		if (name === "followUps/waiting:getAnswered") {
			return backend.answered[args.cardId ?? ""];
		}
		// As the server reads it: the card named while it waits, else the newest.
		if (name === "followUps/waiting:getWaitingCard") {
			return (
				backend.waiting.find((c) => c._id === args.cardId) ??
				backend.waiting[0] ??
				null
			);
		}
		if (name === "followUps/nextStep:get") {
			return backend.nextStep;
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
vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));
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
		backend.called = [];
		backend.nextStep = undefined;
		backend.outcome = "accepted";
		backend.params = {};
		backend.stands = true;
		backend.waiting = [];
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

	/** Answered Harder, with a kit item offered on the next step. */
	const offeredKitItem = () => {
		backend.params = { cardId: "card_c", tier: "standard" };
		backend.nextStep = { kitItem: FIXTURE_KIT_OFFER };
		const hook = renderHook(() => useCheckInData(), undefined);
		act(() => {
			hook.result().actions.pick(HARDER);
		});
		return hook;
	};
	const told = (what: "dismiss" | "shown") =>
		backend.called.filter(([name]) => name === `kits/experimentCard:${what}`);
	const FROM = { cardId: "card_c", moment: "next_step" };

	it("counts a kit item once it's shown, and Not now passes on it once", () => {
		const hook = offeredKitItem();
		hook.rerender(undefined);
		const { installId, itemKey } = FIXTURE_KIT_OFFER;
		expect(told("shown").map(([, args]) => args)).toEqual([
			{ from: FROM, installId, itemKey },
		]);

		act(() => {
			hook.result().actions.close();
			hook.result().actions.leaving();
		});
		expect(told("dismiss").map(([, args]) => args)).toEqual([{ from: FROM }]);
		hook.unmount();
	});

	it("taking the kit item opens its kit there, and isn't passing on it", () => {
		const hook = offeredKitItem();
		act(() => {
			hook.result().actions.tryKitItem();
			hook.result().actions.leaving();
		});
		expect(router.navigate).toHaveBeenCalledWith(offerHref(FIXTURE_KIT_OFFER));
		expect(told("dismiss")).toEqual([]);
		hook.unmount();
	});

	it("takes a kit item down once it's refused, and a tap as it goes opens nothing", async () => {
		backend.stands = false;
		const hook = offeredKitItem();
		expect(hook.result().state.nextStep?.kitItem).toEqual(FIXTURE_KIT_OFFER);
		const tapped = hook.result().actions;
		await act(async () => {
			await Promise.resolve();
		});
		expect(hook.result().state.nextStep).toBeNull();

		act(() => tapped.tryKitItem());
		expect(router.navigate).not.toHaveBeenCalled();
		hook.unmount();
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

	/** An event check-in's push, opening its card (#1249). */
	const fromPush = async (waiting: WaitingCard, newer: WaitingCard[] = []) => {
		backend.params = { cardId: waiting._id, from: "push" };
		backend.waiting = [...newer, waiting];
		const hook = renderHook(() => useCheckInData(), undefined);
		// The return is marked before the card is read.
		await act(async () => {
			await Promise.resolve();
		});
		hook.rerender(undefined);
		return hook;
	};

	it("says Checking in on an event check-in's card, and lets a moment's be declined", async () => {
		backend.outcome = "declined";
		const hook = await fromPush({
			...card("card_m"),
			checkInKind: "moment",
			origin: "event_check_in",
		});
		expect(hook.result().state).toMatchObject({
			declinable: true,
			eyebrow: CHECK_IN.eyebrowEvent,
		});

		await act(async () => {
			hook.result().actions.decline();
			await Promise.resolve();
		});

		expect(backend.called).toContainEqual([
			"followUps/eventCheckIn:decline",
			{ cardId: "card_m" },
		]);
		expect(toast).toHaveBeenCalledWith(CHECK_IN.decline.declined);
		expect(router.back).toHaveBeenCalled();
		hook.unmount();
	});

	it("offers no decline on an event's day, nor once a moment is answered", async () => {
		const day = await fromPush({
			...card("card_d"),
			checkInKind: "day_of",
			origin: "event_check_in",
		});
		expect(day.result().state).toMatchObject({
			declinable: false,
			eyebrow: CHECK_IN.eyebrowEvent,
		});
		day.unmount();

		const moment = await fromPush({
			...card("card_m"),
			checkInKind: "moment",
			origin: "event_check_in",
		});
		act(() => {
			moment.result().actions.pick(BETTER);
		});
		expect(moment.result().state.declinable).toBe(false);
		moment.unmount();
	});

	it("opens the push's own card when a newer card is also waiting", async () => {
		const hook = await fromPush(
			{ ...card("card_d"), checkInKind: "day_of", origin: "event_check_in" },
			[card("card_s")]
		);
		expect(hook.result().state.card?._id).toBe("card_d");
		// Opening the push is the return: its own card, with no gap.
		expect(backend.called).toContainEqual([
			"followUps:markReturn",
			{ cardId: "card_d" },
		]);
		hook.unmount();
	});

	it("closes an event check-in once It got moved: the new day gets its own", async () => {
		const anchor = {
			answers: [
				{
					answer: "steady_enough",
					label: "Steady enough",
					response: "lighter",
				},
				{ answer: "moved", label: "It got moved" },
			],
			date: "2026-12-14",
			kind: "event",
			question: "Today's the day you mentioned. How are you feeling about it?",
		} satisfies WaitingCard["anchor"];
		backend.outcome = {
			anchor: { ...anchor, date: "2026-12-30" },
			outcome: "moved",
		};
		const hook = await fromPush({
			...card("card_d"),
			anchor,
			checkInKind: "day_of",
			origin: "event_check_in",
		});

		await act(async () => {
			hook.result().actions.move("2026-12-30");
			await Promise.resolve();
		});

		expect(backend.called).toContainEqual([
			"followUps/eventMove:moveEvent",
			{ cardId: "card_d", date: "2026-12-30" },
		]);
		expect(router.back).toHaveBeenCalled();
		hook.unmount();
	});

	it("goes nowhere when a decline or a move settles after they've left (#1279 review)", async () => {
		backend.outcome = "declined";
		const moment = await fromPush({
			...card("card_m"),
			checkInKind: "moment",
			origin: "event_check_in",
		});
		await act(async () => {
			moment.result().actions.decline();
			// Swiped down while the decline is on its way.
			moment.result().actions.leaving();
			await new Promise((r) => setTimeout(r, 0));
		});
		expect(toast).toHaveBeenCalledWith(CHECK_IN.decline.declined);
		moment.unmount();

		const anchor = {
			answers: [{ answer: "moved", label: "It got moved" }],
			date: "2026-12-14",
			kind: "event",
			question: "Today's the day you mentioned. How are you feeling about it?",
		} satisfies WaitingCard["anchor"];
		backend.outcome = {
			anchor: { ...anchor, date: "2026-12-30" },
			outcome: "moved",
		};
		const day = await fromPush({
			...card("card_d"),
			anchor,
			checkInKind: "day_of",
			origin: "event_check_in",
		});
		await act(async () => {
			day.result().actions.move("2026-12-30");
			day.result().actions.leaving();
			await new Promise((r) => setTimeout(r, 0));
		});
		expect(backend.called).toContainEqual([
			"followUps/eventMove:moveEvent",
			{ cardId: "card_d", date: "2026-12-30" },
		]);
		day.unmount();

		expect(router.back).not.toHaveBeenCalled();
		expect(router.dismissTo).not.toHaveBeenCalled();
	});

	it("lets a moment's card opened from You's Follow-ups be declined", () => {
		backend.params = {
			cardId: "card_m",
			checkInKind: "moment",
			origin: "event_check_in",
			tier: "standard",
		};
		const hook = renderHook(() => useCheckInData(), undefined);
		expect(hook.result().state).toMatchObject({
			declinable: true,
			eyebrow: CHECK_IN.eyebrowEvent,
		});
		hook.unmount();
	});

	it("keeps Checking back in on a session's card", async () => {
		const hook = await fromPush(card("card_s"));
		expect(hook.result().state).toMatchObject({
			declinable: false,
			eyebrow: CHECK_IN.eyebrow,
		});
		hook.unmount();
	});
});
