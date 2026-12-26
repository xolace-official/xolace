/** Clerk has someone signed in and Convex doesn't, on a phone that may not reach either. */
import { act, createElement } from "react";
import {
	afterEach,
	beforeAll,
	beforeEach,
	expect,
	it,
	onTestFinished,
	vi,
} from "vitest";
import { renderTree } from "@/lib/test/mount-hook";

const auth = vi.hoisted(() => ({ getToken: vi.fn(), signOut: vi.fn() }));
vi.mock("react", async (original) => {
	const { withEffectEventShim } = await import("@/lib/test/effect-event-shim");
	return withEffectEventShim(await original<typeof import("react")>());
});
vi.mock("@clerk/expo", () => ({
	useAuth: () => ({ ...auth, isSignedIn: true }),
}));
vi.mock("@sentry/react-native", () => ({
	captureException: vi.fn(),
	captureMessage: vi.fn(),
}));
vi.mock("convex/react", () => ({
	useConvexAuth: () => ({ isAuthenticated: false, isLoading: false }),
}));
vi.mock("@/lib/widgets/widget-store", () => ({
	clearingWidget: (signOut: () => void) => async () => signOut(),
}));

const NO_CONNECTION = new Error(
	'ClerkJS: Network error at "https://clerk.example/v1/tokens" - TypeError: Network request failed. Please try again.'
);

const answered = (status: number) =>
	Object.assign(new Error("Clerk answered"), { status });

/** A second at a time, so what each timer changes is drawn before the next. */
async function pass(seconds: number) {
	for (let n = 0; n < seconds; n++) {
		// biome-ignore lint/performance/noAwaitInLoops: one second after the other.
		await act(async () => {
			await vi.advanceTimersByTimeAsync(1000);
		});
	}
}

async function starts({ connected }: { connected: boolean }) {
	const { createConnectionModel } = await import(
		"@/lib/connection/connection-model"
	);
	const { ConnectionContext } = await import("@/lib/connection/use-connection");
	const { AuthSyncGuard } = await import("./auth-sync-guard");
	const model = createConnectionModel({
		foreground: true,
		internet: connected ? "online" : "offline",
		socketConnected: connected,
	});
	const tree = renderTree(
		createElement(
			ConnectionContext.Provider,
			{ value: model },
			createElement(AuthSyncGuard)
		)
	);
	onTestFinished(tree.unmount);
	return {
		connects: () =>
			act(() => {
				model.send({ internet: "online", type: "internet" });
				model.send({ connected: true, type: "socket" });
				return Promise.resolve();
			}),
	};
}

beforeAll(() => {
	vi.resetModules();
});
beforeEach(() => {
	vi.useFakeTimers();
	auth.getToken.mockReset();
	auth.signOut.mockReset();
});
afterEach(() => {
	vi.useRealTimers();
});

it("signs nobody out while Xolace can't be reached, whatever Clerk answers", async () => {
	for (const answer of [
		() => Promise.resolve("jwt"),
		() => Promise.resolve(null),
		() => Promise.reject(NO_CONNECTION),
	]) {
		auth.getToken.mockImplementation(answer);
		// biome-ignore lint/performance/noAwaitInLoops: one phone after the other, on one clock.
		await starts({ connected: false });
		await pass(120);
	}
	expect(auth.signOut).not.toHaveBeenCalled();
});

it("signs nobody out for want of an answer from Clerk itself", async () => {
	for (const failure of [
		NO_CONNECTION,
		answered(503),
		answered(429),
		new SyntaxError("JSON Parse error: Unexpected character: <"),
	]) {
		auth.getToken.mockRejectedValue(failure);
		// biome-ignore lint/performance/noAwaitInLoops: one phone after the other, on one clock.
		await starts({ connected: true });
		await pass(120);
	}
	expect(auth.signOut).not.toHaveBeenCalled();
});

it("soon signs out a session that is over, once connected", async () => {
	for (const over of [
		() => Promise.reject(answered(401)),
		() => Promise.reject(answered(404)),
		() => Promise.resolve(null),
	]) {
		auth.signOut.mockReset();
		auth.getToken.mockImplementation(over);
		// biome-ignore lint/performance/noAwaitInLoops: one phone after the other, on one clock.
		const { connects } = await starts({ connected: false });
		await pass(60);
		expect(auth.signOut).not.toHaveBeenCalled();
		await connects();
		await pass(5);
		expect(auth.signOut).toHaveBeenCalledOnce();
	}
});

it("signs out a session whose tokens Convex goes on refusing", async () => {
	auth.getToken.mockResolvedValue("jwt");
	await starts({ connected: true });
	await pass(9);
	expect(auth.signOut).not.toHaveBeenCalled();
	await pass(5);
	expect(auth.signOut).toHaveBeenCalledOnce();
});
