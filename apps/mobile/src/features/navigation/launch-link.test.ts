/**
 * Where a cold start's link goes when the root gate takes its time: the real link rewrite and
 * navigation gate. The router loses a link whose group is shut as it first draws.
 */
import { act } from "react";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import type { RootGate } from "./root-gate";

const app = vi.hoisted(() => ({ opened: vi.fn(), path: "/" }));
vi.mock("expo-router", () => ({
	router: { navigate: app.opened },
	usePathname: () => app.path,
}));
vi.mock("@/lib/landing", () => ({ goHome: vi.fn(), LANDING: "/today" }));
vi.mock("@/lib/pending-links/pending-links", () => ({
	routeKeepingLinks: (_kinds: unknown, path: string) => path,
}));
vi.mock("@/features/widgets/widget-opens", () => ({ noteWidgetOpen: vi.fn() }));

const VENT = "xolace://voice-vent?from=widget";

/** A cold start by this link, with the app lock on or off when the app last ran. */
async function startsBy(link: string, { locked = false } = {}) {
	const { zustandJSONStorage } = await import("@/lib/storage/unified-storage");
	await zustandJSONStorage.setItem("xolace-app-lock-on", locked ? "1" : "0");
	const { holdNavigation, useLetGoOutsideApp } = await import(
		"@/lib/navigation-gate"
	);
	const { redirectSystemPath } = await import("@/app/+native-intent");
	const { useLaunchLink } = await import("./launch-link");
	redirectSystemPath({ initial: true, path: link });
	const root = renderHook((gate: RootGate) => {
		useLetGoOutsideApp(gate !== "loading" && gate !== "(protected)", false);
		useLaunchLink(gate);
	}, "loading" as RootGate);
	onTestFinished(root.unmount);
	return {
		lock: (held: boolean) => act(() => holdNavigation(held)),
		/** The root gate opens this group, and the router shows this path. */
		shows: (gate: RootGate, path: string) => {
			app.path = path;
			root.rerender(gate);
		},
	};
}

beforeEach(() => {
	vi.resetModules();
	app.opened.mockClear();
	app.path = "/";
});
afterEach(() => {
	vi.resetModules();
});

it("opens the link once the app does, after a start so slow that it showed the can't-reach message", async () => {
	const { shows } = await startsBy(VENT);
	shows("(cant-reach)", "/");
	shows("loading", "/");
	shows("(protected)", "/");
	// Today's own first `dismissTo` would take it away again.
	expect(app.opened).not.toHaveBeenCalled();
	shows("(protected)", "/today");
	shows("(protected)", "/voice-vent");
	shows("(protected)", "/today");
	expect(app.opened).toHaveBeenCalledExactlyOnceWith("/voice-vent?from=widget");
});

it("opens it after unlock with the app lock on", async () => {
	const { lock, shows } = await startsBy(VENT, { locked: true });
	shows("(cant-reach)", "/");
	lock(true);
	shows("(protected)", "/");
	shows("(protected)", "/today");
	expect(app.opened).not.toHaveBeenCalled();
	lock(false);
	expect(app.opened).toHaveBeenCalledExactlyOnceWith("/voice-vent?from=widget");
});

it("still opens it after they read crisis resources there", async () => {
	const { shows } = await startsBy(VENT);
	shows("(cant-reach)", "/");
	shows("(cant-reach)", "/need-help");
	shows("(cant-reach)", "/");
	shows("(protected)", "/");
	shows("(protected)", "/today");
	expect(app.opened).toHaveBeenCalledOnce();
});

it("leaves it to the router when nothing came between", async () => {
	const { shows } = await startsBy(VENT);
	shows("(protected)", "/voice-vent");
	shows("(protected)", "/today");
	expect(app.opened).not.toHaveBeenCalled();
});

it("forgets it for someone who has to sign in, or who opened their saved chats meanwhile", async () => {
	const signsIn = await startsBy(VENT);
	signsIn.shows("(cant-reach)", "/");
	signsIn.shows("(first-run)", "/");
	signsIn.shows("(protected)", "/today");
	const chats = await startsBy(VENT);
	chats.shows("(cant-reach)", "/");
	chats.shows("(cant-reach)", "/saved-chats/river");
	chats.shows("(protected)", "/today");
	expect(app.opened).not.toHaveBeenCalled();
});

it("stays where a notification took them", async () => {
	const { shows } = await startsBy(VENT);
	shows("(cant-reach)", "/");
	shows("(protected)", "/");
	shows("(protected)", "/letters");
	shows("(protected)", "/today");
	expect(app.opened).not.toHaveBeenCalled();
});
