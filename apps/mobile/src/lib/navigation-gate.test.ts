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

	it("passes a link through while the gate is open", async () => {
		const gate = await launch(false);
		expect(gate.linkThroughGate("xolace://talk-style", false)).toBe(
			"xolace://talk-style"
		);
	});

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

	it("has nothing to open after unlock for a link that only opens the app", async () => {
		const gate = await launch(true);
		expect(gate.linkThroughGate("xolace://?from=widget", false)).toBe(null);
		gate.holdNavigation(false);
		expect(router.navigate).not.toHaveBeenCalled();
	});

	it("holds a web link as its path, so it can't open in the browser", async () => {
		const gate = await launch(true);
		gate.linkThroughGate("https://www.xolaceinc.com/settings/gifts", false);
		gate.holdNavigation(false);
		expect(router.navigate).toHaveBeenCalledWith("/settings/gifts");
	});

	it("runs onOpen only for the route that opens, never for one replaced or dropped", async () => {
		const gate = await launch(false);
		const now = vi.fn();
		gate.sendRoute({ action: "push", href: "/check-in", onOpen: now });
		expect(now).toHaveBeenCalledTimes(1);

		const replaced = vi.fn();
		const latest = vi.fn();
		gate.holdNavigation(true);
		gate.sendRoute({ action: "push", href: "/welcome-back", onOpen: replaced });
		gate.sendRoute({ action: "navigate", href: "/quotes", onOpen: latest });
		expect(latest).not.toHaveBeenCalled();
		gate.holdNavigation(false);
		expect(replaced).not.toHaveBeenCalled();
		expect(latest).toHaveBeenCalledTimes(1);

		const dropped = vi.fn();
		const toldDropped = vi.fn();
		gate.holdNavigation(true);
		gate.sendRoute({
			action: "push",
			href: "/welcome-back",
			onDrop: toldDropped,
			onOpen: dropped,
		});
		gate.dropRoute();
		gate.holdNavigation(false);
		expect(dropped).not.toHaveBeenCalled();
		expect(toldDropped).toHaveBeenCalledTimes(1);
	});

	it("replays a held replace as a replace (the player's paywall)", async () => {
		const gate = await launch(false);
		gate.holdNavigation(true);
		gate.sendRoute({ action: "replace", href: "/upgrade" });
		expect(router.replace).not.toHaveBeenCalled();
		gate.holdNavigation(false);
		expect(router.replace).toHaveBeenCalledWith("/upgrade");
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
