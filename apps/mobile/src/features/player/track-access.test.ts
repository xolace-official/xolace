/**
 * Who may play a library track without Xolace+ (ADR 0021, #1333).
 * Failure modes: a kindling's track drops to the paywall, or a browse track
 * plays on after Plus ends.
 */
import type { Id } from "@xolace/backend/dataModel";
import { ERROR_CODES } from "@xolace/backend/shared";
import { ConvexError } from "convex/values";
import { act, createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	clearNowPlaying,
	nowPlaying,
	nowPlayingPlayback,
	publishPlayback,
	setNowPlaying,
} from "@/lib/now-playing/now-playing-store";
import {
	type RenderedHook,
	renderHook,
	renderTree,
} from "@/lib/test/mount-hook";
import { NowPlayingHost } from "./now-playing/now-playing-host";
import { usePlayerData } from "./use-player";

const app = vi.hoisted(() => ({
	params: {} as { slug: string; stepId?: string; from?: string },
	plus: "free" as "loading" | "plus" | "free",
	sent: [] as { href: unknown; onOpen?: () => void }[],
}));

vi.mock("expo-router", () => ({
	router: {},
	useLocalSearchParams: () => app.params,
}));
vi.mock("expo-router/react-navigation", () => ({ useIsFocused: () => true }));
vi.mock("expo-glass-effect", () => ({ isLiquidGlassAvailable: () => true }));
const posthog = vi.hoisted(() => ({ capture: () => undefined }));
vi.mock("posthog-react-native", () => ({ usePostHog: () => posthog }));
vi.mock("@/features/purchases/use-plus-entitlement", () => ({
	usePlusEntitlement: () => ({
		isPlus: app.plus === "plus",
		status: app.plus,
	}),
}));
vi.mock("@/lib/navigation-gate", () => ({
	sendRoute: (route: { href: unknown; onOpen?: () => void }) => {
		app.sent.push(route);
		route.onOpen?.();
	},
	useNavigationHeld: () => false,
}));
// The audio itself: each test publishes what it plays.
vi.mock("./now-playing/use-now-playing-audio", () => ({
	useNowPlayingAudio: () => undefined,
}));
vi.mock("./now-playing/use-piece-sound", () => ({
	usePieceSound: () => undefined,
}));

const TWIG = "k57twig" as Id<"path_steps">;
const RAIN = "rain";
const IDLE = nowPlayingPlayback();
const TRACK = {
	attributionText: undefined,
	durationSec: 300,
	expiresAt: Number.MAX_SAFE_INTEGER,
	family: "support" as const,
	narrators: undefined,
	peaks: undefined,
	showCrisisLine: false,
	slug: RAIN,
	thumbUrl: "https://r2.test/thumb",
	title: "Rain",
	trackId: "k9track" as Id<"audio_tracks">,
	url: "https://r2.test/rain",
};
const PLAYING = { ...IDLE, isLoaded: true, isPlaying: true, track: TRACK };
const refusal = () =>
	new ConvexError({
		code: ERROR_CODES.plusRequired,
		message: "Xolace+ required: audio playback",
	});

const open = (params: typeof app.params) => {
	app.params = params;
	return renderHook(() => usePlayerData(), undefined);
};
const statusOf = (
	player: RenderedHook<undefined, ReturnType<typeof usePlayerData>>
) => player.result().player.state.status;

describe("a library track without Xolace+", () => {
	beforeEach(() => {
		clearNowPlaying();
		app.plus = "free";
		app.sent = [];
	});

	it("plays from a twig, and plays on in the mini player and past its end", () => {
		const host = renderTree(createElement(NowPlayingHost));
		const player = open({ slug: RAIN, stepId: TWIG });
		act(() => publishPlayback(PLAYING));
		expect(statusOf(player)).toBe("ready");

		// The last twig: its kindling completes and the unlock ends, the sound doesn't.
		act(() => publishPlayback({ ...PLAYING, didJustFinish: true }));
		expect(statusOf(player)).toBe("ready");
		player.unmount();

		expect(nowPlaying()).toMatchObject({ slug: RAIN, stepId: TWIG });
		expect(app.sent).toEqual([]);
		host.unmount();
	});

	it("opens the paywall from anywhere else", () => {
		const player = open({ from: "topic", slug: RAIN });

		expect(statusOf(player)).toBe("gated");
		expect(nowPlaying()).toBeNull();
		expect(app.sent).toHaveLength(1);
		player.unmount();
	});

	it("opens the paywall, once, on a twig whose kindling has ended", () => {
		const player = open({ slug: RAIN, stepId: TWIG });
		act(() => publishPlayback({ ...IDLE, error: refusal() }));

		expect(statusOf(player)).toBe("gated");
		expect(nowPlaying()).toBeNull();
		expect(app.sent).toHaveLength(1);
		player.unmount();
	});

	it("keeps a playing track when a fresh link is refused, until play needs one", () => {
		const player = open({ slug: RAIN, stepId: TWIG });
		const midway = { ...PLAYING, error: refusal() };
		act(() => publishPlayback(midway));
		expect(statusOf(player)).toBe("ready");
		act(() => publishPlayback({ ...midway, isPlaying: false }));
		expect(statusOf(player)).toBe("ready");
		expect(app.sent).toEqual([]);

		// Play again, on a link that has run out: a new request, refused again.
		act(() =>
			publishPlayback({ ...midway, error: refusal(), isPlaying: false })
		);
		expect(statusOf(player)).toBe("gated");
		expect(nowPlaying()).toBeNull();
		expect(app.sent).toHaveLength(1);
		player.unmount();
	});

	it("stops a browse track when Plus ends, and leaves a twig's playing", () => {
		app.plus = "plus";
		const host = renderTree(createElement(NowPlayingHost));
		act(() => setNowPlaying({ from: "topic", slug: RAIN }));
		app.plus = "free";
		host.rerender(createElement(NowPlayingHost));
		expect(nowPlaying()).toBeNull();

		app.plus = "plus";
		host.rerender(createElement(NowPlayingHost));
		act(() => setNowPlaying({ slug: RAIN, stepId: TWIG }));
		app.plus = "free";
		host.rerender(createElement(NowPlayingHost));
		expect(nowPlaying()).toMatchObject({ slug: RAIN, stepId: TWIG });
		host.unmount();
	});
});
