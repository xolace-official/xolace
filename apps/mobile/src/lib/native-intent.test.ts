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

	it("fails closed while locked when the rewrite throws", async () => {
		gift.route.mockImplementation(() => {
			throw new Error("storage");
		});
		const { redirect } = await load(true);
		expect(redirect({ initial: false, path: "xolace://upgrade" })).toBe(null);
		expect(redirect({ initial: true, path: "xolace://upgrade" })).toBe("/");
	});

	describe("the link to a question they kept", () => {
		const path = "xolace://reflect?kept=k1";

		it("is opened by what knows which screens are up, never by the router", async () => {
			const { redirect } = await load(false);
			const { opensKeptLinks } = await import("@/lib/kept-link");
			const open = vi.fn();
			const stop = opensKeptLinks(open);
			expect(redirect({ initial: false, path })).toBeNull();
			expect(open).toHaveBeenCalledExactlyOnceWith("k1");
			stop();
			expect(redirect({ initial: false, path })).toBe(path);
			expect(open).toHaveBeenCalledOnce();
		});

		it("goes to the router when it starts the app, as does any other Reflect link", async () => {
			const { redirect } = await load(false);
			const { opensKeptLinks } = await import("@/lib/kept-link");
			const open = vi.fn();
			opensKeptLinks(open);
			expect(redirect({ initial: true, path })).toBe(path);
			const plain = "xolace://reflect?from=widget";
			expect(redirect({ initial: false, path: plain })).toBe(plain);
			expect(open).not.toHaveBeenCalled();
		});
	});
});
