/**
 * Who may play a library track without Xolace+ (ADR 0021, #1333).
 * Failure modes: a kindling's track drops to the paywall, or a browse track
 * plays on after Plus ends.
 */
import type { Id } from "@xolace/backend/dataModel";
import { ERROR_CODES } from "@xolace/backend/shared";
import { ConvexError } from "convex/values";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	clearNowPlaying,
	nowPlaying,
	setNowPlaying,
} from "@/lib/now-playing/now-playing-store";
import { renderHook, renderTree } from "@/lib/test/mount-hook";
import { NowPlayingHost } from "./now-playing/now-playing-host";
import { usePlayerData } from "./use-player";

const app = vi.hoisted(() => ({
	params: {} as { slug: string; stepId?: string; from?: string },
	plus: "free" as "loading" | "plus" | "free",
	sent: [] as { href: unknown; onOpen?: () => void }[],
}));

/** The server's side: which twig its active kindling holds, and what it was asked. */
const server = vi.hoisted(() => ({
	/** The active kindling's one waiting twig, which has the track. */
	activeTwig: null as string | null,
	links: 0,
	plus: false,
	requests: 0,
	tended: [] as unknown[],
}));

/** The native player: one sound, whatever its link. */
const native = vi.hoisted(() => {
	const listeners = new Set<() => void>();
	const idle = {
		currentTime: 0,
		didJustFinish: false,
		duration: 300,
		id: 1,
		isBuffering: false,
		isLoaded: true,
		playing: false,
	};
	const sound = {
		emit: (next: Partial<typeof idle>) => {
			sound.status = { ...sound.status, ...next };
			for (const listener of listeners) {
				listener();
			}
		},
		idle,
		listeners,
		status: idle,
	};
	return sound;
});

vi.mock("react", async (original) => {
	const { withEffectEventShim } = await import("@/lib/test/effect-event-shim");
	return withEffectEventShim(await original<typeof import("react")>());
});
vi.mock("expo-audio", async () => {
	const { useMemo, useSyncExternalStore } = await import("react");
	const subscribe = (listener: () => void) => {
		native.listeners.add(listener);
		return () => native.listeners.delete(listener);
	};
	return {
		setAudioModeAsync: () => Promise.resolve(),
		// A new link is a new player, as in expo-audio.
		useAudioPlayer: (url: string | null) =>
			useMemo(
				() => ({
					currentStatus: native.idle,
					id: 1,
					pause: () => native.emit({ playing: false }),
					play: () => native.emit({ didJustFinish: false, playing: true }),
					seekTo: (at: number) => {
						native.emit({ currentTime: at });
						return Promise.resolve();
					},
					setActiveForLockScreen: () => undefined,
					url,
				}),
				[url]
			),
		useAudioPlayerStatus: () =>
			useSyncExternalStore(subscribe, () => native.status),
	};
});
vi.mock("convex/react", async () => {
	const { getFunctionName } = await import("convex/server");
	const convex = {
		query: (_ref: never, args: { slug: string; withRefusal?: boolean }) => {
			server.requests += 1;
			if (!(server.plus || server.activeTwig)) {
				const message = "Xolace+ required: audio playback";
				return Promise.reject(
					args.withRefusal
						? new ConvexError({ code: ERROR_CODES.plusRequired, message })
						: new Error(message)
				);
			}
			server.links += 1;
			return Promise.resolve({
				durationSec: 300,
				expiresAt: Date.now() + LINK_MS,
				family: "support",
				showCrisisLine: false,
				slug: args.slug,
				thumbUrl: "https://r2.test/thumb",
				title: "Rain",
				trackId: "k9track",
				url: `https://r2.test/rain?${server.links}`,
			});
		},
	};
	return {
		useConvex: () => convex,
		useMutation: (ref: never) => (args: { stepId?: string }) => {
			if (getFunctionName(ref) === "paths:completeStep") {
				server.tended.push(args);
				// Its last twig: the kindling completes, and unlocks nothing more.
				if (args.stepId === server.activeTwig) {
					server.activeTwig = null;
				}
			}
			return Promise.resolve(null);
		},
		useQuery: () => undefined,
	};
});
vi.mock("expo-router", () => ({
	router: {},
	useLocalSearchParams: () => app.params,
}));
vi.mock("expo-router/react-navigation", () => ({ useIsFocused: () => true }));
vi.mock("expo-glass-effect", () => ({ isLiquidGlassAvailable: () => true }));
vi.mock("@clerk/expo", () => ({
	getClerkInstance: () => ({ user: { id: "user_1" } }),
}));
const posthog = vi.hoisted(() => ({ capture: () => undefined }));
vi.mock("posthog-react-native", () => ({ usePostHog: () => posthog }));
vi.mock("@/lib/connection/use-connection", () => ({ useOffline: () => false }));
vi.mock("@/lib/haptics", () => ({ playSoftPress: () => undefined }));
vi.mock("@/lib/tool-use/use-mark-tool-used", () => ({
	useMarkToolUsed: () => () => undefined,
}));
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
vi.mock("./now-playing/use-piece-sound", () => ({
	usePieceSound: () => undefined,
}));

const TWIG = "k57twig" as Id<"path_steps">;
const RAIN = "rain";
const LINK_MS = 3_600_000;

/** Lets a link arrive, or be refused: requests, and what they set off. */
const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

const open = async (params: typeof app.params) => {
	app.params = params;
	const player = renderHook(() => usePlayerData().player, undefined);
	await settle();
	return player;
};
type OpenPlayer = Awaited<ReturnType<typeof open>>;
const statusOf = (player: OpenPlayer) => player.result().state.status;
const tapPlay = async (player: OpenPlayer) => {
	act(() => player.result().actions.toggle());
	await settle();
};

describe("a library track without Xolace+", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		app.plus = "free";
		app.sent = [];
		Object.assign(server, {
			activeTwig: TWIG,
			links: 0,
			plus: false,
			requests: 0,
			tended: [],
		});
		native.status = native.idle;
	});
	afterEach(() => {
		clearNowPlaying();
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	it("tends the last twig when its track finishes, and the sound carries on", async () => {
		const host = renderTree(createElement(NowPlayingHost));
		const player = await open({ slug: RAIN, stepId: TWIG });
		await tapPlay(player);
		act(() => player.result().actions.setRepeat(true));

		act(() => native.emit({ currentTime: 299.5 }));
		act(() => native.emit({ currentTime: 0.2 }));
		await settle();
		expect(server.tended).toEqual([{ by: "track", stepId: TWIG }]);
		expect(server.activeTwig).toBeNull();
		expect(statusOf(player)).toBe("ready");
		expect(native.status.playing).toBe(true);

		// And in the mini player, once the player closes.
		player.unmount();
		await settle();
		expect(nowPlaying()).toMatchObject({ slug: RAIN, stepId: TWIG });
		expect(native.status.playing).toBe(true);
		expect(app.sent).toEqual([]);
		host.unmount();
	});

	it("opens the paywall from anywhere else", async () => {
		const player = await open({ from: "topic", slug: RAIN });

		expect(statusOf(player)).toBe("gated");
		expect(nowPlaying()).toBeNull();
		expect(app.sent).toHaveLength(1);
		player.unmount();
	});

	it("opens the paywall, once, on a twig whose kindling has ended", async () => {
		server.activeTwig = null;
		const host = renderTree(createElement(NowPlayingHost));
		const player = await open({ slug: RAIN, stepId: TWIG });

		expect(statusOf(player)).toBe("gated");
		expect(nowPlaying()).toBeNull();
		expect(app.sent).toHaveLength(1);
		player.unmount();
		host.unmount();
	});

	it("keeps a playing track when a fresh link is refused, until play needs one", async () => {
		const host = renderTree(createElement(NowPlayingHost));
		const player = await open({ slug: RAIN, stepId: TWIG });
		await tapPlay(player);

		// The kindling ends and the link runs out; a seek asks for another.
		server.activeTwig = null;
		await settle(LINK_MS);
		act(() => player.result().actions.seek(60));
		await settle();
		expect(server.requests).toBe(2);
		expect(statusOf(player)).toBe("ready");
		expect(native.status.playing).toBe(true);

		await tapPlay(player);
		expect(native.status.playing).toBe(false);
		expect(statusOf(player)).toBe("ready");
		expect(app.sent).toEqual([]);

		// Play again: a new request, refused again.
		await tapPlay(player);
		expect(statusOf(player)).toBe("gated");
		expect(nowPlaying()).toBeNull();
		expect(app.sent).toHaveLength(1);
		player.unmount();
		host.unmount();
	});

	it("stops a browse track when Plus ends, and leaves a twig's playing", async () => {
		app.plus = "plus";
		server.plus = true;
		const host = renderTree(createElement(NowPlayingHost));
		act(() => setNowPlaying({ from: "topic", slug: RAIN }));
		await settle();
		app.plus = "free";
		host.rerender(createElement(NowPlayingHost));
		expect(nowPlaying()).toBeNull();

		app.plus = "plus";
		host.rerender(createElement(NowPlayingHost));
		act(() => setNowPlaying({ slug: RAIN, stepId: TWIG }));
		await settle();
		app.plus = "free";
		host.rerender(createElement(NowPlayingHost));
		expect(nowPlaying()).toMatchObject({ slug: RAIN, stepId: TWIG });
		host.unmount();
	});
});
