import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CONNECTION_GRACE_MS, createConnectionModel } from "./connection-model";

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

const online = () =>
	createConnectionModel({
		foreground: true,
		internet: "online",
		socketConnected: true,
	});

it("says it isn't connected at once, and can't be reached only after the grace", () => {
	const model = online();
	model.send({ connected: false, type: "socket" });
	expect(model.flags()).toMatchObject({
		cantReachXolace: false,
		connected: false,
	});
	vi.advanceTimersByTime(CONNECTION_GRACE_MS);
	expect(model.flags()).toMatchObject({
		cantReachXolace: true,
		connected: false,
	});
	model.send({ connected: true, type: "socket" });
	expect(model.flags()).toMatchObject({
		cantReachXolace: false,
		connected: true,
	});
});

it("isn't connected without internet, whatever the socket still says", () => {
	const model = online();
	model.send({ internet: "offline", type: "internet" });
	expect(model.flags().connected).toBe(false);
});

it("stays not connected as the app comes back, while the grace starts over", () => {
	const model = online();
	model.send({ connected: false, type: "socket" });
	vi.advanceTimersByTime(CONNECTION_GRACE_MS);
	model.send({ type: "background" });
	model.send({ type: "foreground" });
	expect(model.flags()).toMatchObject({
		cantReachXolace: false,
		connected: false,
	});
});

it("tells its listeners as the connection drops", () => {
	const model = online();
	const heard = vi.fn();
	model.subscribe(heard);
	model.send({ connected: false, type: "socket" });
	expect(heard).toHaveBeenCalledOnce();
});
