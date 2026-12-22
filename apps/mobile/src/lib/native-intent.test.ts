import { beforeEach, describe, expect, it, vi } from "vitest";

/** `app/+native-intent` with the real gate; this test lives here, as `app/` holds routes. */
const router = vi.hoisted(() => ({ navigate: vi.fn(), push: vi.fn() }));
/** The pending links' real rule, enough of it: a held gift link opens nothing. */
const keepsGift = (_kinds: unknown, path: string, held: boolean) =>
	held && path.includes("/gift/") ? "/" : path;
const gift = vi.hoisted(() => ({ route: vi.fn() }));
/** Every link kind; the module reloads per test, so by name. */
const LINK_KINDS = ["gift", "kit"].map((name) =>
	expect.objectContaining({ name })
);
const widget = vi.hoisted(() => ({ note: vi.fn() }));
vi.mock("expo-router", () => ({ router }));
vi.mock("@/lib/landing", () => ({ goHome: vi.fn() }));
vi.mock("@/lib/pending-links/pending-links", () => ({
	routeKeepingLinks: gift.route,
}));
vi.mock("@/features/widgets/widget-opens", () => ({
	noteWidgetOpen: widget.note,
}));

async function load(held: boolean) {
	vi.resetModules();
	const gate = await import("@/lib/navigation-gate");
	gate.holdNavigation(held);
	const { redirectSystemPath } = await import("@/app/+native-intent");
	return { gate, redirect: redirectSystemPath };
}

describe("redirectSystemPath", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		// A test that makes it throw never leaks into the next one.
		gift.route.mockReset().mockImplementation(keepsGift);
	});

	it("passes a link through while the app isn't locked", async () => {
		const { redirect } = await load(false);
		expect(redirect({ initial: false, path: "xolace://talk-style" })).toBe(
			"xolace://talk-style"
		);
		expect(widget.note).toHaveBeenCalledWith("xolace://talk-style");
		expect(gift.route).toHaveBeenCalledWith(
			LINK_KINDS,
			"xolace://talk-style",
			false
		);
	});

	it("reads the hold before the gift link, so a locked gift keeps its code and opens nothing", async () => {
		const { gate, redirect } = await load(true);
		expect(redirect({ initial: false, path: "xolace://gift/K7QX-29PM" })).toBe(
			null
		);
		expect(gift.route).toHaveBeenCalledWith(
			LINK_KINDS,
			"xolace://gift/K7QX-29PM",
			true
		);
		gate.holdNavigation(false);
		expect(router.navigate).not.toHaveBeenCalled();
	});

	it("holds a lantern share as its reader path and opens it after unlock", async () => {
		const { gate, redirect } = await load(true);
		expect(
			redirect({
				initial: true,
				path: "https://www.xolaceinc.com/lantern/rain",
			})
		).toBe("/");
		gate.holdNavigation(false);
		expect(router.navigate).toHaveBeenCalledWith("/library/rain?from=share");
	});

	it.each([
		"xolace://kits/link",
		"xolace:///kits/link/?from=chat",
		"/kits/link",
	])(
		"opens nothing for a link to the sheet that asks for a kit's link: %s",
		async (path) => {
			const { redirect } = await load(false);
			expect(redirect({ initial: false, path })).toBe(null);
			expect(redirect({ initial: true, path })).toBe("/");
			expect(redirect({ initial: false, path: "xolace://kits/linked" })).toBe(
				"xolace://kits/linked"
			);
		}
	);

	it("fails closed while locked when the rewrite throws", async () => {
		gift.route.mockImplementation(() => {
			throw new Error("storage");
		});
		const { redirect } = await load(true);
		expect(redirect({ initial: false, path: "xolace://upgrade" })).toBe(null);
		expect(redirect({ initial: true, path: "xolace://upgrade" })).toBe("/");
	});

	it("passes the raw link on when the rewrite throws and nothing is locked", async () => {
		gift.route.mockImplementation(() => {
			throw new Error("storage");
		});
		const { redirect } = await load(false);
		expect(redirect({ initial: false, path: "xolace://upgrade" })).toBe(
			"xolace://upgrade"
		);
	});
});
