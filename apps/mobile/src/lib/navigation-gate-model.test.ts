import { describe, expect, it, vi } from "vitest";
import { createNavigationGate } from "./navigation-gate-model";

describe("createNavigationGate", () => {
	it("drops the waiting route, so a release opens nothing (a sign-out)", () => {
		const open = vi.fn();
		const gate = createNavigationGate<string>(open, { held: true });
		gate.send("/upgrade");
		gate.drop();
		gate.hold(false);
		expect(open).not.toHaveBeenCalled();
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
});
