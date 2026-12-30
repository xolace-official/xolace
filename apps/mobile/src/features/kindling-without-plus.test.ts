/**
 * A user not on Plus has a kindling on every screen that shows one (#1333), and
 * sees a free one being made (#1335). The server answers them only when asked
 * with `withFree`. Failure modes: a screen that forgets it loses the kindling
 * when Plus ends, or its last twig's tend; the end of a session that forgets it
 * never makes a free one; session end or Today pitches Xolace+ to someone who
 * has a kindling, is getting one, or whose week is still open (#1336).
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
import type { KindlingWeek } from "@/lib/convex/use-kindling-week";
import { usePathSession } from "@/lib/path-session/use-path-session";
import { renderHook } from "@/lib/test/mount-hook";
import { useKindlingData } from "./kindling/use-kindling";
import type { PlusStatus } from "./purchases/plus-status";
import { useSession } from "./reflect/session/use-session";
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
	/** Set, the phone's clock is wrong and the server answers by this one. */
	clock: null as number | null,
	loading: false,
	/** The phone's clock. */
	now: 0,
	/** What a test changes of the pitch rules' server half. */
	offer: {} as object,
	/** One object: Convex hands back the same answer until a new one comes. */
	opened: { status: "open" },
	session: undefined as object | undefined,
	status: "active" as "active" | "completed" | "settingUp",
	upsell: null as object | null,
	week: { status: "open" } as KindlingWeek | undefined,
}));
const MINUTE = 60_000;
/** The week ends off the hour: an app that asks by the hour is late to it. */
const USED = {
	buyingMakesOne: true,
	nextFreeAt: 30 * MINUTE,
	now: 0,
	status: "used",
} as const;
const sent = vi.hoisted(() => [] as [name: string, args: unknown][]);
/** What a test changes of the pitch rules' half on the phone. */
const phone = vi.hoisted(() => ({ offers: {} as object }));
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
	useMutation: (ref: never) => (args: unknown) => {
		sent.push([getFunctionName(ref), args]);
		return Promise.resolve(null);
	},
	useQuery: (
		ref: never,
		args: { now: number; withFree?: boolean } | "skip"
	) => {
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
			case "paths/settingUp:get":
				return args.withFree && server.status === "settingUp"
					? { sessionId: SESSION, startedAt: 1 }
					: null;
			case "paths/week:get":
				return server.week?.status === "used" &&
					server.week.nextFreeAt <= (server.clock ?? args.now)
					? server.opened
					: server.week;
			case "sessions:getById":
				return server.session;
			case "sessions:getActive":
				return { _id: SESSION, state: "path_in_progress" };
			case "paths:isKindlingQualifyingSession":
				return true;
			case "plusOffers:offerContext":
				return {
					giftOfferSessionId: null,
					now: 0,
					previousSessionId: null,
					safeguardActive: false,
					sessionId: SESSION,
					...server.offer,
				};
			case "compounding/upsell:get":
				return server.upsell;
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
	MINUTE_MS: 60_000,
	useQueryNow: (step: number) => Math.floor(server.now / step) * step,
	useQueryUtcDay: () => 0,
}));
vi.mock("@/context/session-mode-context", () => ({
	useSessionMode: () => ({ mode: "day" }),
}));
vi.mock("@/store/store", () => ({
	useAppStore: (pick: (s: object) => unknown) =>
		pick({
			plusOfferDismissalCount: 0,
			plusOfferFullStopAt: null,
			plusOfferLastDismissedAt: {},
			plusOfferShownSessionId: null,
			...phone.offers,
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
		server.clock = null;
		server.loading = false;
		server.status = "active";
		server.now = 0;
		server.offer = {};
		phone.offers = {};
		server.session = undefined;
		server.upsell = null;
		server.week = { status: "open" };
		plan.status = "free";
		posthog.capture.mockClear();
		sent.length = 0;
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

	it("shows at session end, with no pitch while it loads", async () => {
		server.loading = true;
		const end = renderHook(
			() =>
				nextKey({
					...useNextStep(SESSION, { state: "completed" }, LETTERS).slot,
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

	type Session = Parameters<typeof useNextStep>[1];
	const atSessionEnd = (opened: Session) =>
		renderHook(
			(session: Session) =>
				nextKey({
					...useNextStep(SESSION, session, LETTERS).slot,
					late: false,
					step: 1,
				}),
			opened
		);

	it("never pitches a kindling at session end while the week is unknown, past the wait too (#1336)", async () => {
		server.status = "completed";
		server.week = undefined;
		const end = atSessionEnd({ state: "path_selected" });
		end.rerender({ state: "completed" });
		await act(() => vi.advanceTimersByTimeAsync(2000));
		expect(end.result()).toBe("none");
		end.unmount();
	});

	it("with none on Today, the card waits for the week before it pitches (#1336)", () => {
		server.status = "completed";
		server.week = undefined;
		const today = renderHook(() => useModules().kindlingEmpty, undefined);
		expect(today.result()).toBeUndefined();

		server.week = USED;
		today.rerender(undefined);
		expect(today.result()).toBe("pitch");

		// The minute the week ends, not at the next hour.
		server.now = USED.nextFreeAt;
		today.rerender(undefined);
		expect(today.result()).toBe("open");
		today.unmount();
	});

	it("is asked for by every way the app ends a session (#1335)", async () => {
		const path = renderHook(() => usePathSession(), undefined);
		await path.result().completePath(true);
		path.unmount();
		const reflect = renderHook(() => useSession("user_1"), undefined);
		await reflect.result().completePath(true);
		await reflect.result().completeAsExit();
		reflect.unmount();

		const ended = { sessionId: SESSION, withFree: true };
		expect(sent).toEqual([
			["sessions:completePath", { ...ended, pathCompleted: true }],
			["sessions:completePath", { ...ended, pathCompleted: true }],
			["sessions:completeSession", ended],
		]);
	});
});
