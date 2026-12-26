/** A sign-out Clerk's server doesn't hear of: by then Clerk has forgotten the person in memory. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
