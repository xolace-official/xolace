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

	it("holds every toast while held, then shows only the latest once released", () => {
		const channel = createToastChannel<string>();
		const stale = vi.fn();
		const latest = vi.fn();
		channel.attach("live");
		channel.hold(true);
		channel.send(stale);
		channel.send(latest);
		channel.attach("live again");
		expect(stale).not.toHaveBeenCalled();
		expect(latest).not.toHaveBeenCalled();
		channel.hold(false);
		expect(stale).not.toHaveBeenCalled();
		expect(latest).toHaveBeenCalledTimes(1);
		expect(latest).toHaveBeenCalledWith("live again");
	});

	it("still waits for the bridge when released before it mounts", () => {
		const channel = createToastChannel<string>();
		const run = vi.fn();
		channel.hold(true);
		channel.send(run);
		channel.hold(false);
		expect(run).not.toHaveBeenCalled();
		channel.attach("live");
		expect(run).toHaveBeenCalledWith("live");
	});

	it("clears the toast on screen when held, and nothing on release or before the bridge mounts", () => {
		const onHold = vi.fn();
		const channel = createToastChannel<string>({ onHold });
		channel.hold(true);
		expect(onHold).not.toHaveBeenCalled();
		channel.hold(false);
		channel.attach("live");
		channel.hold(true);
		expect(onHold).toHaveBeenCalledTimes(1);
		expect(onHold).toHaveBeenCalledWith("live");
		channel.hold(false);
		expect(onHold).toHaveBeenCalledTimes(1);
	});

	it("drops the waiting toast, so nothing shows on release", () => {
		const channel = createToastChannel<string>();
		const run = vi.fn();
		channel.attach("live");
		channel.hold(true);
		channel.send(run);
		channel.drop();
		channel.hold(false);
		expect(run).not.toHaveBeenCalled();
	});
});
