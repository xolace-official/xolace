import { afterEach, describe, expect, it, vi } from "vitest";
import { sendListen } from "./listen-tracker";

describe("sendListen", () => {
	const RETRY_WINDOW_MS = 60_000;

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("stops retrying once another account is signed in", async () => {
		vi.useFakeTimers();
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		const send = vi
			.fn<() => Promise<null>>()
			.mockRejectedValue(new Error("server"));
		let signedIn = "heard-it";

		sendListen(send, () => signedIn === "heard-it");
		signedIn = "someone-else";
		await vi.advanceTimersByTimeAsync(RETRY_WINDOW_MS);

		expect(send).toHaveBeenCalledTimes(1);
	});
});
