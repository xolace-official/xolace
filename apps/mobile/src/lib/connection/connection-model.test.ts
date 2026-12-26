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

it("still can't be reached as the app comes back, until it is connected again", () => {
	const model = online();
	model.send({ connected: false, type: "socket" });
	model.send({ internet: "offline", type: "internet" });
	vi.advanceTimersByTime(CONNECTION_GRACE_MS);
	const heard = vi.fn();
	model.subscribe(heard);
	model.send({ type: "background" });
	model.send({ type: "foreground" });
	expect(model.flags()).toMatchObject({
		cantReachXolace: true,
		connected: false,
		offline: true,
	});
	expect(heard).not.toHaveBeenCalled();
	model.send({ internet: "online", type: "internet" });
	model.send({ connected: true, type: "socket" });
	expect(model.flags()).toMatchObject({
		cantReachXolace: false,
		connected: true,
		offline: false,
	});
});

it("starts the grace over as the app comes back, for a connection just lost", () => {
	const model = online();
	model.send({ connected: false, type: "socket" });
	vi.advanceTimersByTime(CONNECTION_GRACE_MS - 1);
	model.send({ type: "background" });
	model.send({ type: "foreground" });
	vi.advanceTimersByTime(CONNECTION_GRACE_MS - 1);
	expect(model.flags()).toMatchObject({
		cantReachXolace: false,
		connected: false,
	});
	vi.advanceTimersByTime(1);
	expect(model.flags().cantReachXolace).toBe(true);
});

it("tells its listeners as the connection drops", () => {
	const model = online();
	const heard = vi.fn();
	model.subscribe(heard);
	model.send({ connected: false, type: "socket" });
	expect(heard).toHaveBeenCalledOnce();
});

it("times a wait for who is signed in only while the app is open and Xolace can be reached", () => {
	const model = online();
	const pass = (ms: number) => vi.advanceTimersByTime(ms);
	const stalled = () => model.flags().signInStalled;
	model.send({ type: "sign-in", waiting: true });
	pass(9000);
	model.send({ type: "background" });
	pass(60_000);
	model.send({ type: "foreground" });
	pass(9000);
	expect(stalled()).toBe(false);
	model.send({ connected: false, type: "socket" });
	pass(60_000);
	expect(model.flags()).toMatchObject({
		cantReachXolace: true,
		signInStalled: false,
	});
	model.send({ connected: true, type: "socket" });
	pass(9000);
	expect(stalled()).toBe(false);
	pass(1000);
	expect(stalled()).toBe(true);

	// Convex's socket comes and goes while it waits. That says nothing new.
	model.send({ connected: false, type: "socket" });
	model.send({ connected: true, type: "socket" });
	expect(stalled()).toBe(true);
	model.send({ type: "sign-in", waiting: false });
	expect(stalled()).toBe(false);
});
