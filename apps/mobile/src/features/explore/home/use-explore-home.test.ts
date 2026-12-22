/**
 * Explore with a twig's track loaded and no Xolace+ (ADR 0021, #1333).
 * Failure mode: a track only its kindling unlocks starts again from Explore.
 */
import type { Id } from "@xolace/backend/dataModel";
import { act } from "react";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import {
	clearNowPlaying,
	nowPlayingPlayback,
	publishPlayback,
	setNowPlaying,
} from "@/lib/now-playing/now-playing-store";
import { renderHook } from "@/lib/test/mount-hook";
import { useExploreHome } from "./use-explore-home";

// Files in a worker share loaded modules, which keep the mocks they loaded with:
// this one mounts whole hooks, so it starts from none and leaves none.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("expo-router", () => ({ router, useIsFocused: () => true }));
vi.mock("convex/react", () => ({
	useMutation: () => ({
		withOptimisticUpdate: () => () => Promise.resolve(null),
	}),
	useQuery: () => undefined,
}));
vi.mock("expo-glass-effect", () => ({ isLiquidGlassAvailable: () => true }));
const posthog = vi.hoisted(() => ({ capture: () => undefined }));
vi.mock("posthog-react-native", () => ({ usePostHog: () => posthog }));
vi.mock("@/components/shared/toast", () => ({ toast: () => undefined }));
vi.mock("@/features/purchases/use-plus-entitlement", () => ({
	usePlusEntitlement: () => ({ isPlus: false, status: "free" }),
}));
vi.mock("@/lib/convex/use-query-now", () => ({
	HOUR_MS: 3_600_000,
	useQueryNow: () => 0,
}));
vi.mock("@/lib/day-clock", () => ({ useTodayPhase: () => "evening" }));
vi.mock("@/lib/haptics", () => ({
	playSoftPress: () => undefined,
	tap: () => undefined,
}));
vi.mock("@/lib/use-utc-day", () => ({
	useUtcDay: () => ({ day: 0, hour: 0 }),
}));

const TRACK = {
	attributionText: undefined,
	durationSec: 300,
	expiresAt: Number.MAX_SAFE_INTEGER,
	family: "support" as const,
	narrators: undefined,
	peaks: undefined,
	showCrisisLine: false,
	slug: "rain",
	thumbUrl: "https://r2.test/thumb",
	title: "Rain",
	trackId: "k9track" as Id<"audio_tracks">,
	url: "https://r2.test/rain",
};

describe("Explore, on a twig's track without Xolace+", () => {
	afterEach(() => {
		clearNowPlaying();
		router.push.mockClear();
	});

	it("pauses it while it plays, and opens the paywall to play it again", () => {
		const idle = nowPlayingPlayback();
		const toggle = vi.fn();
		const publish = (isPlaying: boolean) =>
			act(() => publishPlayback({ ...idle, isPlaying, toggle, track: TRACK }));
		act(() =>
			setNowPlaying({ slug: "rain", stepId: "k57twig" as Id<"path_steps"> })
		);
		publish(true);
		const explore = renderHook(() => useExploreHome().actions, undefined);
		const tapPlay = () =>
			act(() => explore.result().playHere(TRACK as never, "explore-hour"));

		tapPlay();
		expect(toggle).toHaveBeenCalledTimes(1);
		expect(router.push).not.toHaveBeenCalled();

		publish(false);
		tapPlay();
		expect(toggle).toHaveBeenCalledTimes(1);
		expect(router.push).toHaveBeenCalledWith({
			params: { surface: "browse" },
			pathname: "/upgrade",
		});
		explore.unmount();
	});
});
