import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";

const router = vi.hoisted(() => ({
	navigate: vi.fn(),
	push: vi.fn(),
	replace: vi.fn(),
}));
vi.mock("expo-router", () => ({ router }));
vi.mock("@/lib/landing", () => ({ goHome: vi.fn() }));

/** A fresh gate, as a launch would load it, with the last launch's hint in storage. */
async function launch(lockOnLastTime: boolean) {
	vi.resetModules();
	const { zustandJSONStorage } = await import("@/lib/storage/unified-storage");
	await zustandJSONStorage.setItem(
		"xolace-app-lock-on",
		lockOnLastTime ? "1" : "0"
	);
	return import("./navigation-gate");
}

describe("links through the navigation gate", () => {
	beforeEach(() => vi.clearAllMocks());

	it("leaves a warm link's screen where it is while held, and opens the link after unlock", async () => {
		const gate = await launch(false);
		gate.holdNavigation(true);
		expect(gate.linkThroughGate("xolace://talk-style", false)).toBe(null);
		expect(router.navigate).not.toHaveBeenCalled();
		gate.holdNavigation(false);
		// A path, not the URL: the router hands anything with a scheme to the OS.
		expect(router.navigate).toHaveBeenCalledWith("/talk-style");
	});

	it("holds a cold start's link when the lock was on last time, starting at the landing", async () => {
		const gate = await launch(true);
		expect(gate.linkThroughGate("xolace://vent?from=widget", true)).toBe("/");
		gate.holdNavigation(false);
		expect(router.navigate).toHaveBeenCalledWith("/vent?from=widget");
	});

	it("remembers the lock for the next launch, and forgets it", async () => {
		const gate = await launch(false);
		const { zustandJSONStorage } = await import(
			"@/lib/storage/unified-storage"
		);
		gate.rememberLockAtLaunch(true);
		expect(zustandJSONStorage.getItem("xolace-app-lock-on")).toBe("1");
		gate.rememberLockAtLaunch(false);
		expect(zustandJSONStorage.getItem("xolace-app-lock-on")).toBe("0");
	});

	it("lets go outside the signed-in app, and forgets the lock only on a sign-out", async () => {
		const gate = await launch(true);
		const { zustandJSONStorage } = await import(
			"@/lib/storage/unified-storage"
		);
		gate.linkThroughGate("xolace://upgrade", true);
		const update = renderHook(
			(p: { signedOut: boolean }) => gate.useLetGoOutsideApp(true, p.signedOut),
			{ signedOut: false }
		);
		expect(gate.navigationHeld()).toBe(false);
		expect(router.navigate).not.toHaveBeenCalled();
		expect(zustandJSONStorage.getItem("xolace-app-lock-on")).toBe("1");
		update.rerender({ signedOut: true });
		expect(zustandJSONStorage.getItem("xolace-app-lock-on")).toBe("0");
		update.unmount();
	});
});

describe("a route that something makes way for", () => {
	beforeEach(() => vi.clearAllMocks());

	it("makes way as the route opens, not while it waits, and just before it", async () => {
		const gate = await launch(false);
		const order: string[] = [];
		router.navigate.mockImplementation(() => order.push("opened"));
		gate.holdNavigation(true);
		gate.sendRoute({
			action: "navigate",
			before: () => order.push("made way for the first"),
			href: "/kindling",
		});
		gate.sendRoute({
			action: "navigate",
			before: () => order.push("made way"),
			href: "/letters",
		});
		expect(order).toEqual([]);
		gate.holdNavigation(false);
		expect(order).toEqual(["made way", "opened"]);
	});
});
