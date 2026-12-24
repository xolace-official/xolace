import { describe, expect, it, vi } from "vitest";
import { endWithRetry } from "@/features/talk/end-with-retry";

const noWait = () => Promise.resolve();

describe("endWithRetry", () => {
	it("sends the end again after a failed call", async () => {
		const end = vi
			.fn<() => Promise<boolean>>()
			.mockRejectedValueOnce(new Error("Network request failed"))
			.mockResolvedValueOnce(true);
		await expect(endWithRetry(end, [1000], noWait)).resolves.toBe(true);
		expect(end).toHaveBeenCalledTimes(2);
	});
});
