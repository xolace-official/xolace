import { describe, expect, it, vi } from "vitest";
import { createToastChannel } from "./toast-model";

describe("createToastChannel", () => {
	it("keeps only the latest toast sent before the bridge mounts, and shows it once", () => {
		const channel = createToastChannel<string>();
		const stale = vi.fn();
		const latest = vi.fn();
		channel.send(stale);
		channel.send(latest);
		channel.attach("live");
		channel.attach("live again");
		expect(stale).not.toHaveBeenCalled();
		expect(latest).toHaveBeenCalledTimes(1);
		expect(latest).toHaveBeenCalledWith("live");
	});

	it("waits again after the bridge unmounts", () => {
		const channel = createToastChannel<string>();
		const run = vi.fn();
		channel.attach("first");
		channel.detach();
		channel.send(run);
		expect(run).not.toHaveBeenCalled();
		channel.attach("second");
		expect(run).toHaveBeenCalledWith("second");
	});
});
