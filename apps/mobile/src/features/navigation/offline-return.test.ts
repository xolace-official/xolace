/**
 * Someone who started the app offline leaves it for a moment and comes back, still offline or not:
 * what they had open is still there. The real connection model, root gate, app lock and saved
 * chats' layout, on a fake phone; only what draws is left out.
 */
import {
	act,
	type ComponentType,
	createElement,
	type ReactNode,
	useEffect,
} from "react";
import {
	afterEach,
	beforeAll,
	beforeEach,
	expect,
	it,
	onTestFinished,
	vi,
} from "vitest";
import { createStore, type StoreApi, useStore } from "zustand";
import type { AppLock } from "@/features/app-lock/app-lock-data";
import type { UnlockResult } from "@/features/app-lock/app-lock-types";
import { renderTree } from "@/lib/test/mount-hook";

const phone = vi.hoisted(() => ({
	/** Answers the prompt on screen. */
	answer: undefined as ((result: UnlockResult) => void) | undefined,
	appState: new Set<(next: string) => void>(),
	/** The screens blocked from screenshots, which Android also leaves out of its recents. */
	blocked: new Set<string>(),
	/** The root group, as the layout renders it. */
	gate: "",
	help: undefined as { close: () => void; open: () => void } | undefined,
	/** Crisis help is drawn over the lock. */
	helpShown: false,
	lock: undefined as AppLock["state"] | undefined,
	net: new Set<(next: object) => void>(),
	online: false,
	opened: vi.fn(),
	/** Whose the saved chats are. */
	owner: undefined as unknown as StoreApi<{ is: string | null }>,
	pathname: "/saved-chats/river",
	reloadClerk: vi.fn(),
	savedLayout: undefined as ComponentType | undefined,
	/** The saved chats' routes are open. */
	savedShown: false,
	socket: new Set<(next: object) => void>(),
	state: undefined as object | undefined,
}));

vi.mock("react-native", () => ({
	AppState: {
		addEventListener: (_: string, listener: (next: string) => void) => {
			phone.appState.add(listener);
			return { remove: () => phone.appState.delete(listener) };
		},
		currentState: "active",
	},
	Platform: { OS: "android" },
}));
interface Children {
	children: ReactNode;
}
const reading = () => ({
	isConnected: phone.online,
	isInternetReachable: phone.online,
});
vi.unmock("@/lib/screen-privacy/screen-privacy");
vi.mock("expo-screen-capture", () => ({
	allowScreenCaptureAsync: async (key: string) => phone.blocked.delete(key),
	preventScreenCaptureAsync: async (key: string) => phone.blocked.add(key),
}));
vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));
vi.mock("@react-native-community/netinfo", () => ({
	default: {
		addEventListener: (listener: (next: object) => void) => {
			phone.net.add(listener);
			listener(reading());
			return () => phone.net.delete(listener);
		},
		fetch: () => Promise.resolve(reading()),
	},
}));
vi.mock("@clerk/expo", () => ({
	useAuth: () => ({ isSignedIn: undefined }),
	useClerk: () => ({ status: "error" }),
}));
vi.mock("expo-router", () => {
	const Chat = () => {
		useEffect(() => {
			phone.opened();
		}, []);
		return null;
	};
	const drawn: Record<string, () => ReactNode> = {
		"[conversationId]": () => createElement(Chat),
		"saved-chats": () =>
			phone.savedLayout ? createElement(phone.savedLayout) : null,
	};
	const Stack = Object.assign(({ children }: Children) => children, {
		Protected: ({ children, guard }: Children & { guard: boolean }) =>
			guard ? children : null,
		Screen: ({ name }: { name: string }) => drawn[name]?.() ?? null,
		Toolbar: Object.assign(() => null, { Button: () => null }),
	});
	return {
		Stack,
		usePathname: () => phone.pathname,
		useRootNavigationState: () => phone.state,
	};
});
vi.mock("@expo/material-symbols/arrow_back.xml", () => ({ default: 0 }));
vi.mock("@/components/shared/back-button", () => ({ goBack: vi.fn() }));
vi.mock("@/lib/header-options", () => ({ useHeaderOptions: () => ({}) }));
vi.mock("@/features/launch/launch-store", () => ({
	useLaunchRevealed: () => true,
}));
vi.mock("@/features/chat/cache/chat-store", () => ({
	useChatOwner: () => useStore(phone.owner).is,
}));
vi.mock("@/features/chat/saved/use-saved-chats", () => ({
	useSavedChatsOpen: () => useStore(phone.owner).is !== null,
	useSavedHost: () =>
		useEffect(() => {
			phone.savedShown = true;
			return () => {
				phone.savedShown = false;
			};
		}, []),
}));
vi.mock("@/features/app-lock/device-lock", () => ({
	authenticate: () =>
		new Promise((resolve) => {
			phone.answer = resolve;
		}),
	canAuthenticate: () => Promise.resolve(true),
	// Android 7 to 10: the PIN has a screen of its own.
	PROMPT_LEAVES_APP: true,
	readSetting: () => Promise.resolve({ enabled: true, timeoutMs: 60_000 }),
	saveSetting: vi.fn(),
}));
vi.mock("@/lib/announce", () => ({ quietAnnouncements: vi.fn() }));
vi.mock("@/lib/navigation-gate", () => ({
	dropRoute: vi.fn(),
	holdNavigation: vi.fn(),
	rememberLockAtLaunch: vi.fn(),
}));
vi.mock("@/components/shared/toast", () => ({
	dropHeldToast: vi.fn(),
	holdToasts: vi.fn(),
	toast: vi.fn(),
}));
vi.mock("posthog-react-native", () => ({
	usePostHog: () => ({ capture: vi.fn() }),
}));
vi.mock("@/features/care/help/panel/lock-help", () => ({
	lockHelp: () => {
		const Panel = () => {
			useEffect(() => {
				phone.helpShown = true;
				return () => {
					phone.helpShown = false;
				};
			}, []);
			return null;
		};
		return createElement(Panel);
	},
}));
vi.mock("@/features/app-lock/app-lock-cover", async () => {
	const { useAppLock } = await import("@/features/app-lock/app-lock-data");
	const { useLockHelp } = await import("@/features/app-lock/use-lock-help");
	return {
		AppLockCover: ({
			children,
			help,
		}: {
			children: ReactNode;
			help: (close: () => void) => ReactNode;
		}) => {
			const { actions, state } = useAppLock();
			const { closeHelp, needHelp, readingHelp } = useLockHelp(state.status);
			phone.lock = state;
			phone.help = {
				close: () => {
					closeHelp();
					actions.help(false);
				},
				open: () => {
					needHelp();
					actions.help(true);
				},
			};
			return [
				createElement("chats", { key: "chats" }, children),
				readingHelp
					? createElement("cover", { key: "help" }, help(phone.help.close))
					: null,
			];
		},
	};
});

/** The navigation state with these screens of the saved chats open, the last on top. */
const opened = (...chats: string[]) => ({
	routes: [
		{
			name: "__root",
			state: {
				routes: [
					{
						name: "(cant-reach)",
						state: {
							routes: [
								{ name: "index" },
								{
									name: "saved-chats",
									state: { routes: chats.map((name) => ({ key: name, name })) },
								},
							],
						},
					},
				],
			},
		},
	],
});

const pass = (ms: number) =>
	act(async () => {
		await vi.advanceTimersByTimeAsync(ms);
	});

/** A cold start offline, up to the prompt over the chat they opened from the message. */
async function startsOffline() {
	const { ConnectionProvider } = await import(
		"@/lib/connection/connection-provider"
	);
	const { useCantReachXolace } = await import(
		"@/lib/connection/use-connection"
	);
	const { ClerkLoadRetry } = await import("@/providers/clerk-load-retry");
	const { useRootGate } = await import("./use-root-gate");
	const saved = await import("@/app/(cant-reach)/saved-chats/_layout");
	phone.savedLayout = saved.default;
	const { default: CantReach } = await import("@/app/(cant-reach)/_layout");
	const Root = () => {
		phone.gate = useRootGate({
			authenticated: false,
			// Clerk can't load, so Convex has no token to check.
			authLoading: true,
			cantReachXolace: useCantReachXolace(),
			onboardingComplete: undefined,
			seatHeld: false,
			updateRequired: false,
		});
		return phone.gate === "(cant-reach)" ? createElement(CantReach) : null;
	};
	const convex = {
		connectionState: () => ({ isWebSocketConnected: phone.online }),
		subscribeToConnectionState: (listener: (next: object) => void) => {
			phone.socket.add(listener);
			return () => phone.socket.delete(listener);
		},
	};
	type Props = Parameters<typeof ConnectionProvider>[0];
	const tree = renderTree(
		createElement(
			ConnectionProvider,
			{ convex } as unknown as Props,
			createElement(ClerkLoadRetry, { onRetry: phone.reloadClerk, retries: 0 }),
			createElement(Root)
		)
	);
	onTestFinished(tree.unmount);
	await pass(3000);
	expect(phone.gate).toBe("(cant-reach)");
	// It was tried once more before it was clear that nothing can be reached.
	phone.reloadClerk.mockClear();
}

const answers = (result: UnlockResult) =>
	act(async () => {
		await phone.answer?.(result);
	});

const goes = (state: "active" | "background") =>
	act(() => {
		for (const listener of [...phone.appState]) {
			listener(state);
		}
		return Promise.resolve();
	});

/** Out of the app and back, long enough for anything that starts over to show. */
async function leavesAndReturns() {
	await goes("background");
	await pass(20_000);
	await goes("active");
	await pass(10_000);
}

const connects = () =>
	act(() => {
		phone.online = true;
		for (const listener of phone.net) {
			listener(reading());
		}
		for (const listener of phone.socket) {
			listener({ isWebSocketConnected: true });
		}
		return Promise.resolve();
	});

/** Files share a worker's modules (`isolate: false`): load all of it fresh, so the mocks apply. */
beforeAll(() => {
	vi.resetModules();
});
beforeEach(() => {
	vi.useFakeTimers();
	phone.online = false;
	phone.owner = createStore(() => ({ is: "user_me" }));
	phone.pathname = "/saved-chats/river";
	phone.state = opened("index", "[conversationId]");
	phone.blocked.clear();
});
afterEach(() => {
	vi.useRealTimers();
	vi.clearAllMocks();
});

/** Nothing closed: the chat opened the once, and Clerk isn't loaded again, which remounts the app. */
const stayedOpen = () => {
	expect(phone.gate).toBe("(cant-reach)");
	expect(phone.opened).toHaveBeenCalledOnce();
	expect(phone.reloadClerk).not.toHaveBeenCalled();
};

it("keeps their chat open, and unlocked, after a crisis line was called from it", async () => {
	await startsOffline();
	await answers("success");
	await leavesAndReturns();
	stayedOpen();
	expect(phone.lock?.status).toBe("unlocked");
});

it("keeps crisis help open on the lock after a call, and as Xolace comes back", async () => {
	await startsOffline();
	await answers("cancelled");
	await act(async () => phone.help?.open());
	await leavesAndReturns();
	stayedOpen();
	expect(phone.helpShown).toBe(true);

	await connects();
	await pass(10_000);
	stayedOpen();
	expect(phone.helpShown).toBe(true);

	// Closing it lets the app go on.
	await act(async () => phone.help?.close());
	await pass(1000);
	expect(phone.reloadClerk).toHaveBeenCalledOnce();
});

it("keeps crisis help open though Clerk says by then that nobody is signed in", async () => {
	await startsOffline();
	await answers("cancelled");
	await act(async () => phone.help?.open());
	// Their chats are wiped.
	act(() => phone.owner.setState({ is: null }));
	await pass(1000);
	expect(phone.helpShown).toBe(true);

	await act(async () => phone.help?.close());
	expect(phone.helpShown).toBe(false);
	expect(phone.savedShown).toBe(false);
});

it("lets them in with a PIN, whose screen covers the app", async () => {
	await startsOffline();
	await goes("background");
	await pass(5000);
	await goes("active");
	await pass(500);
	await answers("success");
	await pass(10_000);
	stayedOpen();
	expect(phone.lock?.status).toBe("unlocked");
});

it("closes their chat once Xolace is back, to sign them in", async () => {
	await startsOffline();
	await answers("success");
	await connects();
	expect(phone.gate).toBe("loading");
	await pass(1000);
	expect(phone.reloadClerk).toHaveBeenCalledOnce();
});

it("hides an open chat from screenshots and Android's recents, but not the lock over it", async () => {
	await startsOffline();
	expect(phone.blocked.size).toBe(0);
	await answers("success");
	expect(phone.blocked.size).toBe(1);
	// Long enough away to lock: the cover's window must be free of the block as it opens.
	await goes("background");
	expect(phone.blocked.size).toBe(1);
	await pass(60_000);
	await goes("active");
	expect(phone.blocked.size).toBe(0);
});
