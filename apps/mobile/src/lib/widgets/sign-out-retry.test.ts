/** A sign-out Clerk's server doesn't hear of: by then Clerk has forgotten the person in memory. */
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { useSigningOut } from "../signing-out";
import { clearingWidget } from "./widget-store";

vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));

const answered = (status: number) =>
	Object.assign(new Error("Clerk answered"), { status });

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

it("goes on until Clerk's server has it, so nobody is left neither in nor out", async () => {
	const clerk = vi
		.fn()
		.mockRejectedValueOnce(new Error("Network request failed"))
		.mockRejectedValueOnce(answered(503))
		.mockResolvedValue(undefined);
	const out = vi.fn();
	clearingWidget(clerk)().then(out);
	await vi.waitFor(() => expect(clerk).toHaveBeenCalled());
	// Not again and again at once: a busy server would get busier.
	await vi.advanceTimersByTimeAsync(2900);
	expect(clerk).toHaveBeenCalledOnce();
	expect(out).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(30_000);
	expect(out).toHaveBeenCalledOnce();
	expect(clerk).toHaveBeenCalledTimes(3);
});

it("fails when Clerk refuses it", async () => {
	const clerk = vi.fn().mockRejectedValue(answered(403));
	await expect(clearingWidget(clerk)()).rejects.toMatchObject({ status: 403 });
	expect(clerk).toHaveBeenCalledOnce();
});

it("is over once it worked or was refused, for whoever signs in next", async () => {
	const signingOut = renderHook(useSigningOut, undefined);
	onTestFinished(signingOut.unmount);
	const reads = () => {
		signingOut.rerender(undefined);
		return signingOut.result();
	};
	for (const ends of [
		(settle: PromiseWithResolvers<void>) => settle.resolve(),
		(settle: PromiseWithResolvers<void>) => settle.reject(answered(403)),
	]) {
		const settle = Promise.withResolvers<void>();
		const clerk = vi.fn(() => settle.promise);
		const over = clearingWidget(clerk)().catch(() => undefined);
		// biome-ignore lint/performance/noAwaitInLoops: one sign-out after the other.
		await vi.waitFor(() => expect(clerk).toHaveBeenCalled());
		// Their chats stay closed meanwhile.
		expect(reads()).toBe(true);
		ends(settle);
		await over;
		expect(reads()).toBe(false);
	}
});
