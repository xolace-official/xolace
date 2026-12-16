import { beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ navigate: vi.fn(), push: vi.fn() }));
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

	it("passes a link through while the gate is open", async () => {
		const gate = await launch(false);
		expect(gate.linkThroughGate("/talk-style", false)).toBe("/talk-style");
	});

	it("leaves a warm link's screen where it is while held, and opens the link after unlock", async () => {
		const gate = await launch(false);
		gate.holdNavigation(true);
		expect(gate.linkThroughGate("/talk-style", false)).toBe(null);
		expect(router.navigate).not.toHaveBeenCalled();
		gate.holdNavigation(false);
		expect(router.navigate).toHaveBeenCalledWith("/talk-style");
	});

	it("holds a cold start's link when the lock was on last time, starting at the landing", async () => {
		const gate = await launch(true);
		expect(gate.linkThroughGate("/talk-style", true)).toBe("/");
		gate.holdNavigation(false);
		expect(router.navigate).toHaveBeenCalledWith("/talk-style");
	});

	it("has nothing to open after unlock for a link that only opens the app", async () => {
		const gate = await launch(true);
		expect(gate.linkThroughGate("/", false)).toBe(null);
		gate.holdNavigation(false);
		expect(router.navigate).not.toHaveBeenCalled();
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
});
