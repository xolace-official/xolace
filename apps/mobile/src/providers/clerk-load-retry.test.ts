/** Clerk's first load failed, with Xolace in reach: each new load mounts the whole app anew. */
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

vi.mock("@clerk/expo", () => ({
	getClerkInstance: () => ({ frontendApi: "clerk.example" }),
	useClerk: () => ({ status: "error" }),
}));
vi.mock("@/features/app-update/use-update-help", () => ({
	useOnUpdateHelp: () => false,
}));
vi.mock("@/features/launch/use-cant-reach-help", () => ({
	useOnCantReachHelp: () => false,
}));

const DOWN = () => Promise.reject(new TypeError("Network request failed"));
const answers = (status: number) => () =>
	Promise.resolve(new Response("{}", { status }));
/** Clerk takes the question and never answers it. Android itself puts no limit on that. */
const stalls = (_url: string, init?: RequestInit) =>
	new Promise<Response>((_, reject) => {
		init?.signal?.addEventListener("abort", () => reject(new Error("Aborted")));
	});
const clerk = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const mountsAnew = vi.fn();

async function pass(seconds: number) {
	for (let n = 0; n < seconds; n++) {
		// biome-ignore lint/performance/noAwaitInLoops: one second after the other.
		await act(async () => {
			await vi.advanceTimersByTimeAsync(1000);
		});
	}
}

async function fails(retries: number) {
	const { ClerkLoadRetry } = await import("./clerk-load-retry");
	const tree = renderTree(
		createElement(ClerkLoadRetry, { onRetry: mountsAnew, retries })
	);
	onTestFinished(tree.unmount);
}

beforeAll(() => {
	vi.resetModules();
});
beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal("fetch", clerk);
	clerk.mockReset();
	mountsAnew.mockClear();
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

it("loads Clerk once more soon after its first failure", async () => {
	clerk.mockImplementation(DOWN);
	await fails(0);
	await pass(2);
	expect(mountsAnew).toHaveBeenCalledOnce();
});

it("leaves what they have open alone after that, until Clerk answers", async () => {
	clerk.mockImplementation(DOWN);
	await fails(1);
	await pass(120);
	clerk.mockImplementation(answers(503));
	await pass(120);
	expect(mountsAnew).not.toHaveBeenCalled();
	// It asks at most every 30 seconds, once it has asked a few times.
	expect(clerk.mock.calls.length).toBeLessThan(14);

	clerk.mockImplementation(answers(200));
	await pass(31);
	expect(mountsAnew).toHaveBeenCalledOnce();
	// Never `/v1/environment`: a cache in front of Clerk can answer that while Clerk is down.
	expect(clerk).toHaveBeenLastCalledWith(
		"https://clerk.example/v1/client?_is_native=1",
		expect.objectContaining({ credentials: "omit" })
	);
});

it("asks again when Clerk's server leaves a question unanswered", async () => {
	clerk.mockImplementation(stalls);
	await fails(1);
	await pass(5);
	expect(clerk).toHaveBeenCalledOnce();
	clerk.mockImplementation(answers(200));
	await pass(60);
	expect(mountsAnew).toHaveBeenCalledOnce();
});
