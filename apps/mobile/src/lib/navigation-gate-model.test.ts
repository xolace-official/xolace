import { describe, expect, it, vi } from "vitest";
import { createNavigationGate } from "./navigation-gate-model";

describe("createNavigationGate", () => {
	it("opens a route at once while open", () => {
		const open = vi.fn();
		const gate = createNavigationGate<string>(open);
		gate.send("/talk-style");
		expect(open).toHaveBeenCalledWith("/talk-style");
	});

	it("keeps only the latest route while held, and opens it once on release", () => {
		const open = vi.fn();
		const gate = createNavigationGate<string>(open, { held: true });
		gate.send("/upgrade");
		gate.send("/gift/abc");
		expect(open).not.toHaveBeenCalled();
		gate.hold(false);
		expect(open).toHaveBeenCalledTimes(1);
		expect(open).toHaveBeenCalledWith("/gift/abc");
		gate.hold(true);
		gate.hold(false);
		expect(open).toHaveBeenCalledTimes(1);
	});

	it("drops the waiting route, so a release opens nothing (a sign-out)", () => {
		const open = vi.fn();
		const gate = createNavigationGate<string>(open, { held: true });
		gate.send("/upgrade");
		gate.drop();
		gate.hold(false);
		expect(open).not.toHaveBeenCalled();
	});

	it("tells listeners when it's held or let go, not on every send", () => {
		const gate = createNavigationGate<string>(vi.fn());
		const listener = vi.fn();
		const stop = gate.subscribe(listener);
		gate.hold(true);
		gate.hold(true);
		gate.send("/upgrade");
		gate.hold(false);
		expect(listener).toHaveBeenCalledTimes(2);
		expect(gate.held()).toBe(false);
		stop();
		gate.hold(true);
		expect(listener).toHaveBeenCalledTimes(2);
	});

	it("tells listeners it let go even when the route that waited throws", () => {
		const gate = createNavigationGate<string>(
			() => {
				throw new Error("router not ready");
			},
			{ held: true }
		);
		const listener = vi.fn();
		gate.subscribe(listener);
		gate.send("/upgrade");
		expect(() => gate.hold(false)).toThrow("router not ready");
		expect(gate.held()).toBe(false);
		expect(listener).toHaveBeenCalledTimes(1);
	});

	it("hands over a route that never opens: replaced while held, or dropped", () => {
		const opened: string[] = [];
		const dropped: string[] = [];
		const gate = createNavigationGate<string>(
			(route) => opened.push(route),
			{ held: true },
			(route) => dropped.push(route)
		);
		gate.send("/welcome-back");
		gate.send("/quotes");
		expect(dropped).toEqual(["/welcome-back"]);
		gate.hold(false);
		expect(opened).toEqual(["/quotes"]);
		gate.hold(true);
		gate.send("/upgrade");
		gate.drop();
		expect(dropped).toEqual(["/welcome-back", "/upgrade"]);
		gate.drop();
		expect(dropped).toHaveLength(2);
	});
});
