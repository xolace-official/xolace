/**
 * Failure mode: an early question's arguments drift from the ones Today asks with. Nothing
 * breaks, but the server answers it twice and Today is slow to open again.
 */
import { getFunctionName } from "convex/server";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { useProfileSummary } from "@/lib/profile-summary";
import { renderHook } from "@/lib/test/mount-hook";
import { EARLY_MS, useEarlyToday } from "./use-early-today";
import { useLowerModules, useModules } from "./use-today-modules";
import { useXolacers } from "./xolacers/use-xolacers";

// Test files share loaded modules: these need the mocks below, and later files must not get them.
vi.hoisted(() => {
	vi.resetModules();
});
afterAll(() => {
	vi.resetModules();
});

const convex = vi.hoisted(() => ({
	early: new Set<string>(),
	late: new Set<string>(),
	plus: "free" as "free" | "loading" | "plus",
}));

const key = (query: unknown, args: unknown) =>
	`${getFunctionName(query as never)} ${JSON.stringify(Object.entries(args ?? {}).sort())}`;

vi.mock("convex/react", () => ({
	useConvex: () => client,
	usePaginatedQuery: () => ({ results: [], status: "LoadingFirstPage" }),
	useQuery: (query: unknown, args: unknown) => {
		if (args !== "skip") {
			convex.late.add(key(query, args));
		}
	},
}));
vi.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_1" }) }));
vi.mock("react-native", () => ({
	AppState: { addEventListener: () => ({ remove: () => undefined }) },
}));
vi.mock("@/features/purchases/use-plus-entitlement", () => ({
	usePlusEntitlement: () => ({ status: convex.plus }),
}));
vi.mock("@/lib/chat-v1", () => ({ CHAT_V1: true }));
vi.mock("@/lib/convex/use-full-context", () => ({
	useFullContext: () => undefined,
}));
vi.mock("@/lib/now-playing/now-playing-store", () => ({
	useNowPlaying: () => null,
	useNowPlayingIsPlaying: () => false,
}));
vi.mock("./kindling/use-kept-kindling", () => ({
	useKeptKindling: () => undefined,
}));
vi.mock("./kindling/use-plus-line", () => ({ usePlusLine: () => ({}) }));

const client = {
	watchQuery: (query: unknown, args: unknown) => ({
		onUpdate: () => {
			const asked = key(query, args);
			convex.early.add(asked);
			return () => {
				convex.early.delete(asked);
			};
		},
	}),
};

beforeEach(() => {
	vi.useFakeTimers({ now: new Date("2026-12-31T10:20:30Z") });
	convex.early.clear();
	convex.late.clear();
	convex.plus = "free";
});
afterEach(() => {
	vi.useRealTimers();
});

it("asks early only what Today asks, with the same arguments", () => {
	const early = renderHook(useEarlyToday, true);
	const today = renderHook(() => {
		useProfileSummary();
		useModules();
		useLowerModules();
		useXolacers(true);
	}, undefined);
	// Today asks this one in `useTodayData` itself, without arguments.
	convex.late.add("sessions:getActive []");
	expect(convex.early.size).toBe(9);
	expect([...convex.early].filter((q) => !convex.late.has(q))).toEqual([]);
	today.unmount();
	early.unmount();
});

it("asks about the free week only for a free user", () => {
	convex.plus = "loading";
	const early = renderHook(useEarlyToday, true);
	const week = () => [...convex.early].some((q) => q.startsWith("paths/week"));
	expect(week()).toBe(false);
	convex.plus = "free";
	early.rerender(true);
	expect(week()).toBe(true);
	early.unmount();
});

it("asks nothing before the account can be read, and lets go when it no longer can", () => {
	const early = renderHook(useEarlyToday, false as boolean);
	expect(convex.early.size).toBe(0);
	early.rerender(true);
	expect(convex.early.size).toBe(9);
	early.rerender(false);
	expect(convex.early.size).toBe(0);
	early.unmount();
});

it("lets go once Today has had time to ask for itself", () => {
	const early = renderHook(useEarlyToday, true);
	vi.advanceTimersByTime(EARLY_MS);
	expect(convex.early.size).toBe(0);
	early.unmount();
});
