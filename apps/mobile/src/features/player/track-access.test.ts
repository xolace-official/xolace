/**
 * Who may play a library track without Xolace+ (ADR 0021, #1333).
 * Failure modes: a kindling's track drops to the paywall, or a browse track
 * plays on after Plus ends.
 */
import type { Id } from "@xolace/backend/dataModel";
import { ERROR_CODES } from "@xolace/backend/shared";
import { ConvexError } from "convex/values";
import { act, createElement, Fragment } from "react";
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	onTestFinished,
	vi,
} from "vitest";
import {
	clearNowPlaying,
	nowPlaying,
	setNowPlaying,
} from "@/lib/now-playing/now-playing-store";
import { renderHook, renderTree } from "@/lib/test/mount-hook";
import { NowPlayingHost } from "./now-playing/now-playing-host";
import { useMiniPlayer } from "./now-playing/use-mini-player";
import { usePlayerData } from "./use-player";

// Files in a worker share loaded modules, which keep the mocks they loaded with:
// this one mounts whole hooks, so it starts from none and leaves none.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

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

// New each test: an ended kindling's twigs never come back.
let twigs = 0;
let twig: Id<"path_steps">;
let newerTwig: Id<"path_steps">;
const RAIN = "rain";
const LINK_MS = 3_600_000;
/** Longer than a player keeps retrying an uncoded error. */
const RETRIES_MS = 10_000;

/** Lets a link arrive, or be refused: requests, and what they set off. */
const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

// Unmounted even when a test fails, so it can't play on into the next one.
const mountHost = () => {
	const host = renderTree(createElement(NowPlayingHost));
	onTestFinished(host.unmount);
	return host;
};
const open = async (params: typeof app.params) => {
	app.params = params;
	const player = renderHook(() => usePlayerData().player, undefined);
	onTestFinished(player.unmount);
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
		twigs += 1;
		twig = `k57twig${twigs}` as Id<"path_steps">;
		newerTwig = `k57newer${twigs}` as Id<"path_steps">;
		app.plus = "free";
		app.sent = [];
		Object.assign(server, {
			activeTwig: twig,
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
		mountHost();
		const player = await open({ slug: RAIN, stepId: twig });
		await tapPlay(player);
		act(() => player.result().actions.setRepeat(true));

		act(() => native.emit({ currentTime: 299.5 }));
		act(() => native.emit({ currentTime: 0.2 }));
		await settle();
		expect(server.tended).toEqual([{ by: "track", stepId: twig }]);
		expect(server.activeTwig).toBeNull();
		expect(statusOf(player)).toBe("ready");
		expect(native.status.playing).toBe(true);

		// And in the mini player, once the player closes.
		player.unmount();
		await settle();
		expect(nowPlaying()).toMatchObject({ slug: RAIN, stepId: twig });
		expect(native.status.playing).toBe(true);
		expect(app.sent).toEqual([]);
	});

	it("opens the paywall from anywhere else", async () => {
		const player = await open({ from: "topic", slug: RAIN });

		expect(statusOf(player)).toBe("gated");
		expect(nowPlaying()).toBeNull();
		expect(app.sent).toHaveLength(1);
	});

	it("opens the paywall, once, on a twig whose kindling has ended", async () => {
		server.activeTwig = null;
		mountHost();
		const player = await open({ slug: RAIN, stepId: twig });

		expect(statusOf(player)).toBe("gated");
		expect(nowPlaying()).toBeNull();
		expect(app.sent).toHaveLength(1);
	});

	it("keeps a playing track when a fresh link is refused, until play needs one", async () => {
		mountHost();
		const player = await open({ slug: RAIN, stepId: twig });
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
	});

	it("drops the mini player's track when play is refused, so a newer kindling's opens", async () => {
		mountHost();
		const evening = await open({ slug: RAIN, stepId: twig });
		await tapPlay(evening);
		evening.unmount();
		// It plays to its end, tending the last twig, and the link runs out overnight.
		act(() => native.emit({ didJustFinish: true, playing: false }));
		await settle(LINK_MS);

		const mini = renderHook(() => useMiniPlayer(), undefined);
		act(() => mini.result()?.actions.toggle());
		await settle();
		expect(mini.result()).toBeNull();
		mini.unmount();

		server.activeTwig = newerTwig;
		const morning = await open({ slug: RAIN, stepId: newerTwig });
		expect(statusOf(morning)).toBe("ready");
		expect(app.sent).toEqual([]);
	});

	it("opens a newer kindling's twig on a track refused a link while it played", async () => {
		mountHost();
		const first = await open({ slug: RAIN, stepId: twig });
		await tapPlay(first);
		server.activeTwig = null;
		await settle(LINK_MS);
		act(() => first.result().actions.seek(60));
		await settle();
		await tapPlay(first);
		first.unmount();

		server.activeTwig = newerTwig;
		const newer = await open({ slug: RAIN, stepId: newerTwig });
		expect(statusOf(newer)).toBe("ready");
		await tapPlay(newer);
		expect(native.status.playing).toBe(true);
		expect(app.sent).toEqual([]);
	});

	it("asks once when the plan is known, so a refusal is told at once", async () => {
		server.activeTwig = null;
		mountHost();
		await open({ slug: RAIN, stepId: twig });
		await settle(RETRIES_MS);
		expect(server.requests).toBe(1);
	});

	it.each(["plus", "loading"] as const)(
		"keeps asking until the server hears of a purchase, while the plan is %s",
		async (plan) => {
			app.plus = plan;
			server.activeTwig = null;
			mountHost();
			act(() => setNowPlaying({ slug: RAIN, stepId: twig }));
			await settle();

			server.plus = true;
			await settle(RETRIES_MS);
			app.plus = "plus";
			const player = await open({ slug: RAIN, stepId: twig });
			expect(statusOf(player)).toBe("ready");
		}
	);

	it("opens a twig's track that was waiting for the plan to load", async () => {
		app.plus = "loading";
		app.params = { slug: RAIN, stepId: twig };
		const shown: string[] = [];
		const Player = () => {
			const { player } = usePlayerData();
			shown.push(player.state.status);
			return null;
		};
		// As in the app: the screens come before the host, so their effects run first.
		const screens = () =>
			createElement(
				Fragment,
				null,
				createElement(Player),
				createElement(NowPlayingHost)
			);
		const tree = renderTree(screens());
		onTestFinished(tree.unmount);
		await settle();
		expect(shown.at(-1)).toBe("loading");

		app.plus = "free";
		tree.rerender(screens());
		await settle();
		expect(shown.at(-1)).toBe("ready");
		expect(nowPlaying()).toMatchObject({ slug: RAIN, stepId: twig });
		expect(app.sent).toEqual([]);
	});

	it("stops a browse track when Plus ends, and leaves a twig's playing", async () => {
		app.plus = "plus";
		server.plus = true;
		const host = mountHost();
		act(() => setNowPlaying({ from: "topic", slug: RAIN }));
		await settle();
		app.plus = "free";
		host.rerender(createElement(NowPlayingHost));
		expect(nowPlaying()).toBeNull();

		app.plus = "plus";
		host.rerender(createElement(NowPlayingHost));
		act(() => setNowPlaying({ slug: RAIN, stepId: twig }));
		await settle();
		app.plus = "free";
		host.rerender(createElement(NowPlayingHost));
		expect(nowPlaying()).toMatchObject({ slug: RAIN, stepId: twig });
	});
});
