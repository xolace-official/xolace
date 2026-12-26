import {
	afterEach,
	beforeAll,
	beforeEach,
	expect,
	it,
	onTestFinished,
	vi,
} from "vitest";
import { renderHook } from "@/lib/test/mount-hook";

const clerk = vi.hoisted(() => ({
	captureMessage: vi.fn(),
	getToken: vi.fn(),
	isSignedIn: true,
	sessionId: "sess_a",
}));
vi.mock("@clerk/expo", () => ({
	useAuth: () => ({
		getToken: clerk.getToken,
		isSignedIn: clerk.isSignedIn,
		sessionId: clerk.sessionId,
	}),
}));
vi.mock("@sentry/react-native", () => ({
	captureMessage: clerk.captureMessage,
}));

/** What Clerk 5 throws once its own retries are over without a connection. */
const NO_CONNECTION = new Error(
	'ClerkJS: Network error at "https://clerk.example/v1/tokens" - TypeError: Network request failed. Please try again.'
);
/** An answer of its server, as `ClerkAPIResponseError` carries it. */
const answered = (status: number) =>
	Object.assign(new Error("Clerk answered"), { status });

/** Convex asks for its token, as it does shortly before the last one runs out. */
async function asksForToken() {
	const { useResilientClerkAuth } = await import("./use-resilient-clerk-auth");
	const hook = renderHook(useResilientClerkAuth, undefined);
	onTestFinished(hook.unmount);
	const given = vi.fn();
	hook.result().getToken().then(given);
	return { given, rerender: () => hook.rerender(undefined) };
}

beforeAll(() => {
	vi.resetModules();
});
beforeEach(() => {
	vi.useFakeTimers();
	clerk.isSignedIn = true;
	clerk.sessionId = "sess_a";
	clerk.getToken.mockReset();
	clerk.captureMessage.mockReset();
});
afterEach(() => {
	vi.useRealTimers();
});

it("keeps Convex waiting while Clerk can't be reached, and gives the token once it can", async () => {
	clerk.getToken.mockRejectedValue(NO_CONNECTION);
	const { given } = await asksForToken();
	await vi.advanceTimersByTimeAsync(60 * 60_000);
	// "No token" would end the session: Convex drops the sign-in, and the app what was open.
	expect(given).not.toHaveBeenCalled();
	expect(clerk.captureMessage).not.toHaveBeenCalled();

	clerk.getToken.mockResolvedValue("jwt");
	await vi.advanceTimersByTimeAsync(10_000);
	expect(given).toHaveBeenCalledExactlyOnceWith("jwt");
});

it("waits for whatever isn't a refusal: Clerk down, busy, or a login page of the Wi-Fi in its place", async () => {
	for (const failure of [
		answered(503),
		answered(429),
		new SyntaxError("JSON Parse error: Unexpected character: <"),
	]) {
		clerk.getToken.mockRejectedValue(failure);
		// biome-ignore lint/performance/noAwaitInLoops: one phone after the other, on one clock.
		const { given } = await asksForToken();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(given).not.toHaveBeenCalled();
	}
});

it("soon says there is no token for a session that is over", async () => {
	for (const over of [
		() => Promise.reject(answered(401)),
		() => Promise.reject(answered(404)),
		() => Promise.resolve(null),
	]) {
		clerk.getToken.mockImplementation(over);
		// biome-ignore lint/performance/noAwaitInLoops: one phone after the other, on one clock.
		const { given } = await asksForToken();
		await vi.advanceTimersByTimeAsync(7000);
		expect(given).toHaveBeenCalledExactlyOnceWith(null);
	}
});

it("gives Clerk's first answers after an outage the time to settle, as at any other time", async () => {
	for (const unsettled of [
		() => Promise.resolve(null),
		() => Promise.reject(answered(401)),
	]) {
		clerk.getToken.mockRejectedValue(NO_CONNECTION);
		// biome-ignore lint/performance/noAwaitInLoops: one phone after the other, on one clock.
		const { given } = await asksForToken();
		await vi.advanceTimersByTimeAsync(60_000);
		clerk.getToken.mockImplementation(unsettled);
		await vi.advanceTimersByTimeAsync(5000);
		expect(given).not.toHaveBeenCalled();
		clerk.getToken.mockResolvedValue("jwt");
		await vi.advanceTimersByTimeAsync(1000);
		expect(given).toHaveBeenCalledExactlyOnceWith("jwt");
	}
});

it("starts that time over when the connection goes again in the middle of it", async () => {
	clerk.getToken.mockResolvedValue(null);
	const { given } = await asksForToken();
	await vi.advanceTimersByTimeAsync(5000);
	clerk.getToken.mockRejectedValue(NO_CONNECTION);
	await vi.advanceTimersByTimeAsync(60_000);
	clerk.getToken.mockResolvedValue(null);
	await vi.advanceTimersByTimeAsync(5000);
	expect(given).not.toHaveBeenCalled();
	clerk.getToken.mockResolvedValue("jwt");
	await vi.advanceTimersByTimeAsync(1000);
	expect(given).toHaveBeenCalledExactlyOnceWith("jwt");
});

it("does so when Clerk itself kept trying all through the outage", async () => {
	clerk.getToken.mockImplementationOnce(
		() => new Promise((give) => setTimeout(() => give(null), 60_000))
	);
	clerk.getToken.mockResolvedValue("jwt");
	const { given } = await asksForToken();
	await vi.advanceTimersByTimeAsync(61_000);
	expect(given).toHaveBeenCalledExactlyOnceWith("jwt");
});

it("ends at once, with no token, when the session it was for does", async () => {
	for (const ends of [
		() => {
			clerk.isSignedIn = false;
		},
		() => {
			clerk.sessionId = "sess_b";
		},
	]) {
		let late: (token: string) => void = () => undefined;
		clerk.isSignedIn = true;
		clerk.sessionId = "sess_a";
		// Clerk goes on by itself for minutes before it says anything.
		clerk.getToken.mockImplementation(
			() =>
				new Promise((give) => {
					late = give;
				})
		);
		// biome-ignore lint/performance/noAwaitInLoops: one phone after the other, on one clock.
		const { given, rerender } = await asksForToken();
		await vi.advanceTimersByTimeAsync(1000);
		ends();
		rerender();
		await vi.advanceTimersByTimeAsync(0);
		expect(given).toHaveBeenCalledExactlyOnceWith(null);
		late("jwt of sess_a");
		await vi.advanceTimersByTimeAsync(60_000);
		expect(given).toHaveBeenCalledOnce();
	}
	expect(clerk.captureMessage).not.toHaveBeenCalled();
});
