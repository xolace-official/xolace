/** What reaches the check-in after a tapped notification has opened a screen over it (#1420). */
import { act } from "react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeScreen } from "@/lib/test/fake-screen";
import { renderHook } from "@/lib/test/mount-hook";
import type { CheckInAnswer, WaitingCard } from "./coming-back-model";
import { useLeavesWhenGone } from "./leave-check-in";
import { useNextStep } from "./use-next-step";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const app = vi.hoisted(() => ({
	router: {
		back: vi.fn(),
		canGoBack: () => true,
		dismissTo: vi.fn(),
		navigate: vi.fn(),
	},
	screen: undefined as unknown,
}));

vi.mock("convex/react", () => ({ useQuery: () => null }));
vi.mock("expo-router", () => ({
	router: app.router,
	useNavigation: () => app.screen,
}));
vi.mock("posthog-react-native", () => ({ usePostHog: () => ({}) }));
vi.mock("@/components/shared/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/check-in-analytics", () => ({
	trackTalkOpened: vi.fn(),
	trackToolOpened: vi.fn(),
}));
vi.mock("@/lib/connection/use-connection", () => ({
	useCantReachXolace: () => false,
}));
vi.mock("@/lib/convex/use-query-now", () => ({
	HOUR_MS: 1,
	useQueryNow: () => 0,
}));
vi.mock("@/lib/haptics", () => ({ playErrorNotice: vi.fn() }));
vi.mock("@/lib/kit-offer/use-kit-offer", () => ({
	useKitOffer: () => ({ pass: vi.fn(), refused: false, take: vi.fn() }),
}));

let screen = fakeScreen();
beforeEach(() => {
	vi.clearAllMocks();
	screen = fakeScreen();
	app.screen = screen;
});

describe("Talk, waiting for the answer to be saved", () => {
	const waiting = () => {
		let save: (saved: boolean) => void = () => undefined;
		const saved = new Promise<boolean>((resolve) => {
			save = resolve;
		});
		const leave = vi.fn();
		const step = renderHook(
			() =>
				useNextStep(
					{ _id: "card1", tier: "a" } as unknown as WaitingCard,
					{ answer: "heavier", response: "heavier" } as CheckInAnswer,
					{ leave, resolved: () => saved }
				),
			null
		);
		act(() => {
			step.result().talk();
		});
		expect(step.result().talking).toBe(true);
		return {
			leave,
			saves: () =>
				act(async () => {
					save(true);
					await saved;
				}),
			step,
		};
	};

	it("opens once it is", async () => {
		const { leave, saves, step } = waiting();
		await saves();
		expect(leave).toHaveBeenCalledOnce();
		expect(app.router.navigate).toHaveBeenCalledOnce();
		step.unmount();
	});

	it("gives up under a screen a tap opened, and can be asked for again", async () => {
		const { leave, saves, step } = waiting();
		screen.openOver();
		await saves();
		expect(leave).not.toHaveBeenCalled();
		expect(app.router.dismissTo).not.toHaveBeenCalled();
		expect(app.router.navigate).not.toHaveBeenCalled();
		expect(step.result().talking).toBe(false);
		step.unmount();
	});
});

describe("a check-in whose card is gone", () => {
	it("closes, but only once it is in front", () => {
		const checkIn = renderHook<boolean, void>(useLeavesWhenGone, false);
		screen.openOver();
		checkIn.rerender(true);
		expect(app.router.back).not.toHaveBeenCalled();
		screen.comeBack();
		expect(app.router.back).toHaveBeenCalledOnce();
		checkIn.unmount();
	});
});
