/**
 * A kindling outlives Plus on every screen that shows one (#1333). The server
 * answers a user not on Plus only when asked with `withFree`. Failure modes:
 * a screen that forgets it loses the kindling when Plus ends, or its last
 * twig's tend; session end pitches a kindling to someone who has one.
 */
import type { Id } from "@xolace/backend/dataModel";
import { getFunctionName } from "convex/server";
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
import { renderHook } from "@/lib/test/mount-hook";
import { useKindlingData } from "./kindling/use-kindling";
import type { PlusStatus } from "./purchases/plus-status";
import { nextKey } from "./session-end/session-end-model";
import { useNextStep } from "./session-end/use-next-step";
import { useModules } from "./today/use-today-modules";

// Files in a worker share loaded modules, which keep the mocks they loaded with:
// this one mounts whole hooks, so it starts from none and leaves none.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const SESSION = "k17session" as Id<"sessions">;

/** The server's side, for a user not on Plus. */
const server = vi.hoisted(() => ({
	loading: false,
	status: "active" as "active" | "completed",
}));
const plan = vi.hoisted(() => ({ status: "free" as PlusStatus }));
const kindling = vi.hoisted(() => {
	const twig = {
		_id: "k57twig",
		actionType: "music_topic_sleep_rest",
		kind: "music",
		order: 0,
		params: { slug: "rain" },
		piece: { _id: "m17piece", state: "ready" },
		title: "Rain",
		why: "For tonight.",
	};
	const path = { _id: "k97path", generatedAt: 0, sessionId: "k17session" };
	return {
		active: { ...path, twigs: [{ ...twig, state: "pending" }] },
		completed: {
			...path,
			status: "completed",
			twigs: [{ ...twig, state: "done" }],
		},
	};
});

vi.mock("convex/react", () => ({
	useAction: () => () => Promise.resolve(null),
	useConvex: () => ({ query: () => Promise.resolve(null) }),
	useConvexAuth: () => ({ isAuthenticated: true, isLoading: false }),
	useMutation: () => () => Promise.resolve(null),
	useQuery: (ref: never, args: { withFree?: boolean } | "skip") => {
		if (args === "skip") {
			return;
		}
		switch (getFunctionName(ref)) {
			case "paths:getActive":
				if (server.loading) {
					return;
				}
				return args.withFree && server.status === "active"
					? kindling.active
					: null;
			case "paths:getLatest":
				return args.withFree ? kindling.completed : null;
			case "paths:isKindlingQualifyingSession":
				return true;
			case "plusOffers:offerContext":
				return {
					giftOfferSessionId: null,
					now: 0,
					previousSessionId: null,
					safeguardActive: false,
					sessionId: SESSION,
				};
			case "compounding/upsell:get":
				return null;
			default:
				return;
		}
	},
}));
vi.mock("@/features/purchases/use-plus-entitlement", () => ({
	usePlusEntitlement: () => ({ isPlus: false, status: plan.status }),
}));
vi.mock("expo-router", () => ({
	router: {},
	useFocusEffect: () => undefined,
	useIsFocused: () => true,
	useNavigation: () => ({ isFocused: () => true }),
	useRouter: () => ({ push: () => undefined }),
}));
vi.mock("expo-glass-effect", () => ({ isLiquidGlassAvailable: () => true }));
vi.mock("@sentry/react-native", () => ({ captureException: () => undefined }));
const posthog = vi.hoisted(() => ({ capture: vi.fn() }));
vi.mock("posthog-react-native", () => ({ usePostHog: () => posthog }));
vi.mock("@/components/shared/toast", () => ({ toast: () => undefined }));
vi.mock("@/lib/connection/use-connection", () => ({ useOffline: () => false }));
vi.mock("@/lib/convex/use-full-context", () => ({
	useFullContext: () => null,
}));
vi.mock("@/lib/convex/use-query-now", () => ({
	HOUR_MS: 3_600_000,
	useQueryNow: () => 0,
	useQueryUtcDay: () => 0,
}));
vi.mock("@/store/store", () => ({
	useAppStore: (pick: (s: object) => unknown) =>
		pick({
			plusOfferDismissalCount: 0,
			plusOfferFullStopAt: null,
			plusOfferLastDismissedAt: {},
			plusOfferShownSessionId: null,
		}),
}));

const LETTERS = {
	offer: () => ({ waiting: false, write: false }),
	openRead: () => undefined,
	openWrite: () => undefined,
	readShown: () => undefined,
	tile: null,
	writePassed: () => undefined,
	writeShown: () => undefined,
};

describe("a kindling without Plus", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		server.loading = false;
		server.status = "active";
		plan.status = "free";
		posthog.capture.mockClear();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("shows on Today, and its last twig tended", () => {
		const today = renderHook(() => useModules().kindling, undefined);
		expect(today.result()?.twigs).toMatchObject([{ state: "pending" }]);

		server.status = "completed";
		today.rerender(undefined);
		expect(today.result()?.twigs).toMatchObject([{ state: "done" }]);
		today.unmount();
	});

	it("shows on the Kindling screen, and its last twig tended", () => {
		const screen = renderHook(() => useKindlingData().state, undefined);
		expect(screen.result().status).toBe("ready");

		server.status = "completed";
		screen.rerender(undefined);
		expect(screen.result().view?.states).toEqual(["done"]);
		screen.unmount();
	});

	it("tells PostHog the plan once it's known, and never waits for it (#1334)", async () => {
		plan.status = "loading";
		const screen = renderHook(() => useKindlingData().actions, undefined);
		const opened = ["path_opened", { pathId: "k97path" }];
		expect(posthog.capture.mock.calls).toEqual([opened]);
		screen.result().open("k57twig", false);
		await act(() => vi.advanceTimersByTimeAsync(0));

		plan.status = "free";
		screen.rerender(undefined);
		screen.result().open("k57twig", false);
		await act(() => vi.advanceTimersByTimeAsync(0));

		const started = { actionType: "music_topic_sleep_rest", pathId: "k97path" };
		expect(posthog.capture.mock.calls).toEqual([
			opened,
			["step_started", started],
			["step_started", { ...started, tier: "free" }],
		]);
		screen.unmount();
	});

	it.each(["free", "plus"] as const)(
		"tells PostHog a user on %s opened it and started a twig, its track or its piece, once each (#1334)",
		async (tier) => {
			plan.status = tier;
			const screen = renderHook(() => useKindlingData().actions, undefined);
			const { open, playPiece } = screen.result();
			for (const again of [false, true]) {
				open("k57twig", again);
				playPiece("k57twig", again);
			}
			await act(() => vi.advanceTimersByTimeAsync(0));

			const started = {
				actionType: "music_topic_sleep_rest",
				pathId: "k97path",
				tier,
			};
			expect(posthog.capture.mock.calls).toEqual([
				["path_opened", { pathId: "k97path", tier }],
				["step_started", started],
				["step_started", started],
			]);
			screen.unmount();
		}
	);

	it("shows at session end, with no pitch while it loads", async () => {
		server.loading = true;
		const end = renderHook(
			() =>
				nextKey({
					...useNextStep(SESSION, {}, LETTERS).slot,
					late: false,
					step: 1,
				}),
			undefined
		);
		// The listener match settles; only the kindling is still on its way.
		await act(() => vi.advanceTimersByTimeAsync(0));
		expect(end.result()).toBe("loading");

		server.loading = false;
		end.rerender(undefined);
		expect(end.result()).toBe("kindling");
		end.unmount();
	});
});
