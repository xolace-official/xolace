/**
 * Clerk fails while Convex is up, with Convex's own client over a socket of ours: it stops or
 * pauses that socket for as long as it waits for a token, and says all the while it is connected.
 */
import { ConvexReactClient, useConvexAuth } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { act, createElement, type ReactNode } from "react";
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
import { renderTree } from "@/lib/test/mount-hook";

interface ClerkAuth {
	isLoaded: boolean;
	isSignedIn: boolean | undefined;
	sessionId: string | null | undefined;
}
const clerk = vi.hoisted(() => ({
	auth: undefined as unknown as StoreApi<ClerkAuth>,
	getToken: vi.fn(),
}));
vi.mock("@clerk/expo", () => ({
	useAuth: () => ({
		...useStore(clerk.auth),
		getToken: (options: object) => clerk.getToken(options),
	}),
}));
vi.mock("@sentry/react-native", () => ({ captureMessage: vi.fn() }));
vi.mock("react-native", () => ({
	AppState: {
		addEventListener: () => ({ remove: () => undefined }),
		currentState: "active",
	},
	Platform: { OS: "ios" },
}));
vi.mock("@react-native-community/netinfo", () => {
	const online = { isConnected: true, isInternetReachable: true };
	return {
		default: {
			addEventListener: (listener: (next: object) => void) => {
				listener(online);
				return () => undefined;
			},
			fetch: () => Promise.resolve(online),
		},
	};
});
vi.mock("@/features/app-update/use-update-help", () => ({
	useOnUpdateHelp: () => false,
}));
vi.mock("@/features/launch/use-cant-reach-help", () => ({
	useOnCantReachHelp: () => false,
}));

const signedIn = (sessionId: string): ClerkAuth => ({
	isLoaded: true,
	isSignedIn: true,
	sessionId,
});
const SIGNED_OUT: ClerkAuth = {
	isLoaded: true,
	isSignedIn: false,
	sessionId: null,
};

/** Clerk forgot them in memory, and its server has not answered the sign-out. */
const HALF_SIGNED_OUT: ClerkAuth = {
	isLoaded: false,
	isSignedIn: undefined,
	sessionId: undefined,
};

const base64Url = (value: object) =>
	Buffer.from(JSON.stringify(value)).toString("base64url");
let minted = 0;
/** A new one each time, good for a minute, as Clerk's are. */
function jwt() {
	minted += 1;
	const iat = Math.floor(Date.now() / 1000);
	return `${base64Url({ alg: "none" })}.${base64Url({ exp: iat + 60, iat, jti: minted })}.x`;
}
const DOWN = () => Promise.reject(new Error("Clerk answered 503"));
const HANGS = () => new Promise<never>(() => undefined);

const u64 = (n: number) => {
	const bytes = Buffer.alloc(8);
	bytes.writeBigUInt64LE(BigInt(n));
	return bytes.toString("base64");
};

/** Convex is down too. */
let convexDown = false as boolean;

/** Convex's server, as far as its client's sign-in goes. */
class Socket {
	static open: Socket | null = null;
	onclose: ((event: object) => void) | null = null;
	onmessage: ((event: { data: string }) => void) | null = null;
	onopen: (() => void) | null = null;
	readyState = 0;
	private version = { identity: 0, querySet: 0, ts: 0 };

	constructor() {
		setTimeout(() => {
			if (convexDown) {
				this.close();
				return;
			}
			this.readyState = 1;
			Socket.open = this;
			this.onopen?.();
		}, 10);
	}
	close() {
		this.readyState = 3;
		if (Socket.open === this) {
			Socket.open = null;
		}
		setTimeout(() => this.onclose?.({ code: 1000, reason: "" }), 1);
	}
	send(data: string) {
		const message = JSON.parse(data);
		if (message.type === "Authenticate") {
			this.moves({ identity: message.baseVersion + 1 });
		} else if (message.type === "ModifyQuerySet") {
			this.moves({ querySet: message.newVersion });
		}
	}
	/** The token it was given has run out. */
	refuses() {
		this.says({
			authUpdateAttempted: false,
			baseVersion: this.version.identity - 1,
			error: "Token expired",
			type: "AuthError",
		});
	}
	private moves(next: Partial<Socket["version"]>) {
		const from = this.version;
		this.version = { ...from, ...next, ts: from.ts + 1 };
		const encoded = (at: Socket["version"]) => ({ ...at, ts: u64(at.ts) });
		this.says({
			endVersion: encoded(this.version),
			modifications: [],
			startVersion: encoded(from),
			type: "Transition",
		});
	}
	private says(message: object) {
		setTimeout(() => this.onmessage?.({ data: JSON.stringify(message) }), 1);
	}
}

/** A second at a time, so what each timer changes is drawn before the next. */
async function pass(seconds: number) {
	for (let n = 0; n < seconds; n++) {
		// biome-ignore lint/performance/noAwaitInLoops: one second after the other.
		await act(async () => {
			await vi.advanceTimersByTimeAsync(1000);
		});
	}
}
const clerkSays = (next: ClerkAuth) =>
	act(async () => {
		clerk.auth.setState(next, true);
		await Promise.resolve();
	});

/** The app from its providers down to the root gate. */
async function starts() {
	const { ConnectionProvider } = await import(
		"@/lib/connection/connection-provider"
	);
	const { useCantReachXolace } = await import(
		"@/lib/connection/use-connection"
	);
	const { useRootGate } = await import("@/features/navigation/use-root-gate");
	const { useResilientClerkAuth } = await import("./use-resilient-clerk-auth");
	const convex = new ConvexReactClient("https://xolace.convex.cloud", {
		logger: false,
		webSocketConstructor: Socket as unknown as typeof WebSocket,
	});
	const app = { authenticated: false, gate: "loading" };
	const Root = () => {
		const { isAuthenticated, isLoading } = useConvexAuth();
		app.authenticated = isAuthenticated;
		app.gate = useRootGate({
			authenticated: isAuthenticated,
			authLoading: isLoading,
			cantReachXolace: useCantReachXolace(),
			onboardingComplete: isAuthenticated ? true : undefined,
			seatHeld: false,
			updateRequired: false,
		});
		return null;
	};
	const Convex = ConvexProviderWithClerk as unknown as (props: {
		children?: ReactNode;
		client: ConvexReactClient;
		useAuth: typeof useResilientClerkAuth;
	}) => ReactNode;
	const drawn = (loads: number) =>
		createElement(
			ConnectionProvider,
			{ convex } as Parameters<typeof ConnectionProvider>[0],
			createElement(
				Convex,
				{ client: convex, key: loads, useAuth: useResilientClerkAuth },
				createElement(Root)
			)
		);
	const tree = renderTree(drawn(0));
	onTestFinished(async () => {
		tree.unmount();
		await convex.close();
	});
	/** Clerk is loaded once more, which mounts everything below it anew. */
	const clerkLoadsAgain = () => tree.rerender(drawn(1));
	return { app, clerkLoadsAgain };
}

/** Signed in, until Convex refused the token and Clerk doesn't come back with another. */
async function losesItsToken() {
	const { app } = await starts();
	await pass(3);
	expect(app).toEqual({ authenticated: true, gate: "(protected)" });
	clerk.getToken.mockImplementation(HANGS);
	Socket.open?.refuses();
	await pass(2);
	expect(Socket.open).toBeNull();
	return app;
}

beforeAll(() => {
	vi.resetModules();
});
beforeEach(() => {
	vi.useFakeTimers();
	Socket.open = null;
	convexDown = false;
	clerk.auth = createStore<ClerkAuth>(() => signedIn("sess_a"));
	clerk.getToken.mockImplementation(async () => jwt());
});
afterEach(() => {
	vi.useRealTimers();
});

it("connects again for someone who signs in soon after a session ended", async () => {
	const app = await losesItsToken();
	await clerkSays(SIGNED_OUT);
	await pass(5);
	clerk.getToken.mockImplementation(async () => jwt());
	await clerkSays(signedIn("sess_b"));
	await pass(5);
	expect(Socket.open).not.toBeNull();
	expect(app).toEqual({ authenticated: true, gate: "(protected)" });
});

it("connects again when another session takes over at once", async () => {
	const app = await losesItsToken();
	clerk.getToken.mockImplementation(async () => jwt());
	await clerkSays(signedIn("sess_b"));
	await pass(5);
	expect(Socket.open).not.toBeNull();
	expect(app).toEqual({ authenticated: true, gate: "(protected)" });
});

it("offers crisis help at a cold start whose token never comes, until it does", async () => {
	clerk.getToken.mockImplementation(DOWN);
	const { app } = await starts();
	await pass(5);
	// A slow start is no outage.
	expect(app.gate).toBe("loading");
	await pass(10);
	expect(app.gate).toBe("(cant-reach)");
	await pass(10 * 60);
	expect(app.gate).toBe("(cant-reach)");

	clerk.getToken.mockImplementation(async () => jwt());
	await pass(5);
	expect(app).toEqual({ authenticated: true, gate: "(protected)" });
});

it("offers crisis help while Clerk hasn't heard of a log out", async () => {
	const { app } = await starts();
	await pass(3);
	await clerkSays(HALF_SIGNED_OUT);
	await pass(5);
	expect(app.gate).toBe("loading");
	await pass(10);
	expect(app.gate).toBe("(cant-reach)");
	await clerkSays(SIGNED_OUT);
	await pass(1);
	expect(app.gate).toBe("(first-run)");
});

it("goes on offering it while Clerk, which can't load, is loaded again and again", async () => {
	clerk.auth.setState(HALF_SIGNED_OUT, true);
	const { app, clerkLoadsAgain } = await starts();
	await pass(15);
	expect(app.gate).toBe("(cant-reach)");
	clerkLoadsAgain();
	await pass(1);
	expect(app.gate).toBe("(cant-reach)");
});

it("is no stranger's phone when the connection drops with Clerk having someone signed in", async () => {
	const { app } = await starts();
	await pass(3);
	// Convex has let go of them, for want of a token.
	clerk.getToken.mockResolvedValue(null);
	Socket.open?.refuses();
	await pass(8);
	expect(app).toEqual({ authenticated: false, gate: "(first-run)" });
	convexDown = true;
	Socket.open?.close();
	await pass(5);
	expect(app.gate).toBe("(cant-reach)");
	await clerkSays(SIGNED_OUT);
	expect(app.gate).toBe("(first-run)");
});
