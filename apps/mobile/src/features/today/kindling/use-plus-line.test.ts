/**
 * The quiet Xolace+ line on a free user's kindling on Today (#1337). Failure
 * modes: it sells to someone it mustn't (on Plus, not known to be free, under a
 * safeguard, on a kindling the server says no for, in a cooldown or full stop,
 * beside a gift offer);
 * someone who talks every few days hardly sees it; its paywall opens can't be told apart, or
 * ask for a kindling the user already has.
 */
import { getFunctionName } from "convex/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlusStatus } from "@/features/purchases/plus-status";
import { renderHook } from "@/lib/test/mount-hook";
import { useModules } from "../use-today-modules";

vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const DAY = 86_400_000;
const NOW = 1000 * DAY;

const world = vi.hoisted(() => ({
	active: undefined as object | null | undefined,
	device: {} as Record<string, unknown>,
	kept: new Map<string, string>(),
	offer: undefined as object | undefined,
	plan: "free" as string,
}));
const posthog = vi.hoisted(() => ({ capture: vi.fn() }));
const router = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("convex/react", () => ({
	useConvex: () => ({ query: () => Promise.resolve(null) }),
	useMutation: () => () => Promise.resolve(null),
	useQuery: (ref: never, args: object | "skip") => {
		if (args === "skip") {
			return;
		}
		switch (getFunctionName(ref)) {
			case "paths:getActive":
				return world.active;
			case "plusOffers:offerContext":
				return world.offer;
			default:
				return;
		}
	},
}));
vi.mock("@/features/purchases/use-plus-entitlement", () => ({
	usePlusEntitlement: () => ({
		isPlus: world.plan === "plus",
		status: world.plan,
	}),
}));
vi.mock("expo-router", () => ({ router, useIsFocused: () => true }));
vi.mock("posthog-react-native", () => ({ usePostHog: () => posthog }));
vi.mock("@/lib/haptics", () => ({ playSoftPress: () => undefined }));
vi.mock("@/lib/convex/use-query-now", () => ({
	HOUR_MS: 3_600_000,
	useQueryNow: () => 0,
	useQueryUtcDay: () => 0,
}));
vi.mock("@/lib/convex/use-kindling-week", () => ({
	useKindlingWeek: () => ({ week: undefined }),
}));
vi.mock("@/lib/convex/use-full-context", () => ({
	useFullContext: () => null,
}));
vi.mock("@/lib/storage/unified-storage", () => ({
	zustandJSONStorage: {
		getItem: (key: string) => world.kept.get(key) ?? null,
		setItem: (key: string, value: string) => {
			world.kept.set(key, value);
			return Promise.resolve();
		},
	},
}));
vi.mock("@/store/store", () => ({
	useAppStore: (pick: (s: object) => unknown) => pick(world.device),
}));

const kindling = (id: string, plusLine?: true) => ({
	_id: id,
	generatedAt: NOW,
	plusLine,
	sessionId: "s2",
	twigs: [
		{ _id: "t1", kind: "breathing", order: 1, state: "pending", why: "" },
	],
});
const OFFER = {
	giftOfferSessionId: null,
	now: NOW,
	previousSessionId: "s1",
	safeguardActive: false,
	sessionId: "s2",
};

const today = () => renderHook(() => useModules(), undefined);
type Today = ReturnType<typeof today>;
const shows = (t: Today) => {
	t.rerender(undefined);
	return t.result().plusLine.shows;
};
const see = (t: Today) => {
	t.result().plusLine.markSeen();
	t.rerender(undefined);
};

beforeEach(() => {
	world.active = kindling("k1", true);
	world.device = {
		plusOfferDismissalCount: 0,
		plusOfferFullStopAt: null,
		plusOfferLastDismissedAt: {},
		plusOfferShownSessionId: null,
	};
	world.kept.clear();
	world.offer = OFFER;
	world.plan = "free" satisfies PlusStatus;
	posthog.capture.mockClear();
	router.push.mockClear();
});

describe("the Xolace+ line on Today's kindling", () => {
	it("shows on a free user's kindling, and goes when they upgrade, leaving the kindling as it was", () => {
		const t = today();
		expect(shows(t)).toBe(true);
		const { kindling: before } = t.result();

		world.plan = "plus";
		expect(shows(t)).toBe(false);
		expect(t.result().kindling).toEqual(before);

		world.plan = "free";
		expect(shows(t)).toBe(true);
		world.plan = "loading";
		expect(shows(t)).toBe(false);
		t.unmount();
	});

	it.each<[string, Partial<typeof world>]>([
		["the plan is loading", { plan: "loading" }],
		["there is no kindling", { active: null }],
		["the kindling hasn't loaded", { active: undefined }],
		["the server says no for it", { active: kindling("k1") }],
		["the pitch rules haven't loaded", { offer: undefined }],
		["a safeguard is active", { offer: { ...OFFER, safeguardActive: true } }],
	])("doesn't show while %s", (_, change) => {
		Object.assign(world, change);
		const t = today();
		expect(shows(t)).toBe(false);
		t.unmount();
	});

	it("rests a week after a pitch is dismissed, then comes back", () => {
		const t = today();
		see(t);
		world.device = {
			...world.device,
			plusOfferLastDismissedAt: { session_close: NOW },
		};
		expect(shows(t)).toBe(false);

		world.offer = { ...OFFER, now: NOW + 7 * DAY };
		expect(shows(t)).toBe(true);
		t.unmount();
	});

	it("rests a month in the full stop", () => {
		world.device = {
			...world.device,
			plusOfferDismissalCount: 3,
			plusOfferFullStopAt: NOW,
			plusOfferLastDismissedAt: { session_close: NOW },
		};
		world.offer = { ...OFFER, now: NOW + 29 * DAY };
		const t = today();
		expect(shows(t)).toBe(false);

		world.offer = { ...OFFER, now: NOW + 30 * DAY };
		expect(shows(t)).toBe(true);
		t.unmount();
	});

	it("comes back once the cooldown ends for someone who talks every few days, though a pitch showed last session", () => {
		const t = today();
		see(t);
		// Every session end pitches, and they dismiss the first.
		const atSession = (days: number, session: number, id: string) => {
			world.active = kindling(id, true);
			world.device = {
				...world.device,
				plusOfferDismissalCount: 1,
				plusOfferLastDismissedAt: { session_close: NOW },
				plusOfferShownSessionId: `s${session}`,
			};
			world.offer = {
				...OFFER,
				now: NOW + days * DAY,
				previousSessionId: `s${session - 1}`,
				sessionId: `s${session}`,
			};
			const shown = shows(t);
			world.offer = {
				...world.offer,
				previousSessionId: `s${session}`,
				sessionId: `s${session + 1}`,
			};
			return [shown, shows(t)];
		};
		expect(atSession(0, 2, "k1")).toEqual([false, false]);
		expect(atSession(5, 3, "k1")).toEqual([false, false]);
		expect(atSession(9, 4, "k2")).toEqual([true, true]);
		posthog.capture.mockClear();
		see(t);
		expect(posthog.capture).toHaveBeenCalledTimes(1);
		expect(atSession(15, 5, "k2")).toEqual([true, true]);
		expect(atSession(19, 6, "k3")).toEqual([true, true]);
		t.unmount();
	});

	it.each([false, true])(
		"rests beside a gift offer and the session after, then comes back (seen before: %s)",
		(seenBefore) => {
			const t = today();
			if (seenBefore) {
				see(t);
			}
			const offered = { ...OFFER, giftOfferSessionId: "s2" };
			world.offer = offered;
			expect(shows(t)).toBe(false);

			world.offer = { ...offered, previousSessionId: "s2", sessionId: "s3" };
			expect(shows(t)).toBe(false);

			world.offer = { ...offered, previousSessionId: "s3", sessionId: "s4" };
			expect(shows(t)).toBe(true);
			t.unmount();
		}
	);

	it("tells PostHog it was seen once per kindling, across returns and launches", () => {
		const t = today();
		see(t);
		see(t);
		t.unmount();
		const relaunched = today();
		see(relaunched);
		world.active = kindling("k2", true);
		relaunched.rerender(undefined);
		see(relaunched);
		relaunched.unmount();

		const seen = (pathId: string) => [
			"plus_upsell_shown",
			{ pathId, surface: "kindling_line" },
		];
		expect(posthog.capture.mock.calls).toEqual([seen("k1"), seen("k2")]);
	});

	it("opens the paywall under its own name, without asking for a kindling", () => {
		const t = today();
		t.result().plusLine.open();
		expect(posthog.capture.mock.calls).toEqual([
			["plus_upsell_tapped", { pathId: "k1", surface: "kindling_line" }],
		]);
		expect(router.push.mock.calls).toEqual([
			[{ params: { surface: "kindling_line" }, pathname: "/upgrade" }],
		]);
		t.unmount();
	});
});
