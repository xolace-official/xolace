import { act, createElement, Fragment } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GiftLinkHost } from "@/features/gifts/link/gift-link-host";
import { GIFT_LINK } from "@/features/gifts/link/gift-link-model";
import { keepGiftCode } from "@/features/gifts/link/pending-gift";
import { isPresentedRoute } from "@/features/navigation/presented-routes";
import { holdNavigation } from "@/lib/navigation-gate";
import { setLinkOpener } from "@/lib/pending-links/link-openers";
import { SHOW_TIMEOUT_MS } from "@/lib/pending-links/open-gate";
import {
	type LinkKind,
	referrerValue,
} from "@/lib/pending-links/pending-link-model";
import {
	keepLink,
	resetPendingLinksForTest,
} from "@/lib/pending-links/pending-links";
import { PendingLinksOpener } from "@/lib/pending-links/pending-links-opener";
import { renderTree } from "@/lib/test/mount-hook";

// Files share a worker's modules: the navigation gate may hold another file's router.
vi.hoisted(() => vi.resetModules());

/** Where the app is (`usePathname`), and what was pushed. */
const app = vi.hoisted(() => ({ opened: [] as string[], path: "/today" }));

vi.mock("expo-router", () => ({
	router: {
		dismissTo: () => undefined,
		navigate: () => undefined,
		push: (href: string | { params: { code: string } }) =>
			app.opened.push(
				typeof href === "string" ? href : `/gift/${href.params.code}`
			),
		replace: () => undefined,
	},
	usePathname: () => app.path,
}));

/** A second kind whose screen is a pushed page, as a kit page would be. */
const KIT: LinkKind = {
	fromLink: () => undefined,
	fromReferrer: (referrer) => referrerValue(referrer, "kit"),
	name: "kit",
	openPath: (id) => `/kit/${id}`,
};

/** The gift host and the one opener, mounted as the root hosts are. */
function mountApp(kinds: readonly LinkKind[], uncovered = true) {
	setLinkOpener(KIT, (open) => {
		const path = open.type === "link" ? KIT.openPath(open.value) : "/kit";
		app.opened.push(path);
		return path;
	});
	const node = (covered: boolean) =>
		createElement(
			Fragment,
			null,
			createElement(GiftLinkHost),
			createElement(PendingLinksOpener, {
				isPresented: isPresentedRoute,
				kinds,
				uncovered: !covered,
			})
		);
	const tree = renderTree(node(!uncovered));
	/** The app moves to `path` (or stays, re-rendering). */
	const at = (path: string, covered = false) => {
		app.path = path;
		tree.rerender(node(covered));
		return [...app.opened];
	};
	return { at, unmount: tree.unmount };
}

describe("the link opener", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		resetPendingLinksForTest();
		holdNavigation(false);
		app.opened = [];
		app.path = "/today";
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("opens a kept gift code's claim sheet over Today, as before kinds", () => {
		keepGiftCode("K7QX-29PM");
		app.path = "/";
		const { at, unmount } = mountApp([GIFT_LINK]);
		expect(at("/")).toEqual([]);
		expect(at("/today")).toEqual(["/gift/K7QX-29PM"]);
		unmount();
	});

	it("opens the next kind once the gift's sheet is gone, however it was left", () => {
		keepGiftCode("K7QX-29PM");
		keepLink(KIT, "xyz", "link");
		const { at, unmount } = mountApp([GIFT_LINK, KIT]);
		expect(at("/today")).toEqual(["/gift/K7QX-29PM"]);
		expect(at("/gift/K7QX-29PM")).toEqual(["/gift/K7QX-29PM"]);
		// Left by a tab tap, not back to Today.
		expect(at("/you")).toEqual(["/gift/K7QX-29PM", "/kit/xyz"]);
		unmount();
	});

	it("holds the next kind while a pushed page it opened is up", () => {
		keepGiftCode("K7QX-29PM");
		keepLink(KIT, "xyz", "link");
		const { at, unmount } = mountApp([KIT, GIFT_LINK]);
		expect(at("/today")).toEqual(["/kit/xyz"]);
		expect(at("/kit/xyz")).toEqual(["/kit/xyz"]);
		expect(at("/today")).toEqual(["/kit/xyz", "/gift/K7QX-29PM"]);
		unmount();
	});

	it("opens the next kind when the opened screen never shows", () => {
		keepGiftCode("K7QX-29PM");
		keepLink(KIT, "xyz", "link");
		const { at, unmount } = mountApp([GIFT_LINK, KIT]);
		expect(at("/today")).toEqual(["/gift/K7QX-29PM"]);
		act(() => vi.advanceTimersByTime(SHOW_TIMEOUT_MS - 1));
		expect(app.opened).toEqual(["/gift/K7QX-29PM"]);
		act(() => vi.advanceTimersByTime(1));
		expect(app.opened).toEqual(["/gift/K7QX-29PM", "/kit/xyz"]);
		unmount();
	});

	it("opens nothing under the app lock, and keeps waiting for a screen it holds", () => {
		keepGiftCode("K7QX-29PM");
		keepLink(KIT, "xyz", "link");
		// Locked before the opener's render caught up: it reads the lock when it looks.
		holdNavigation(true);
		const { at, unmount } = mountApp([GIFT_LINK, KIT]);
		expect(app.opened).toEqual([]);
		at("/today", true);
		holdNavigation(false);
		// Nothing was taken and queued behind the lock (a sign-out there would drop it).
		expect(app.opened).toEqual([]);
		expect(at("/today")).toEqual(["/gift/K7QX-29PM"]);
		// Locked again before the sheet showed: its clock waits for unlock.
		holdNavigation(true);
		at("/today", true);
		act(() => vi.advanceTimersByTime(SHOW_TIMEOUT_MS * 10));
		holdNavigation(false);
		expect(at("/today")).toEqual(["/gift/K7QX-29PM"]);
		expect(at("/gift/K7QX-29PM")).toEqual(["/gift/K7QX-29PM"]);
		expect(at("/today")).toEqual(["/gift/K7QX-29PM", "/kit/xyz"]);
		unmount();
	});
});
