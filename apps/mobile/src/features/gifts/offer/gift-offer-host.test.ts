import { createElement, Fragment } from "react";
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";

/** The router and the server, as the app sees them. */
const app = vi.hoisted(() => ({
	/** What the server was told about the offer, in order. */
	calls: [] as string[],
	opened: [] as string[],
	path: "/today",
}));

vi.mock("react", async (original) => {
	const { withEffectEventShim } = await import("@/lib/test/effect-event-shim");
	return withEffectEventShim(await original<typeof import("react")>());
});
vi.mock("expo-router", () => ({ usePathname: () => app.path }));
vi.mock("@/lib/navigation-gate", () => ({
	navigationHeld: () => false,
	sendRoute: () => undefined,
}));
vi.mock("./gift-offer-card", () => ({ GiftOfferCard: () => null }));
vi.mock("./use-gift-offer", () => {
	const due = { moment: "gifting_season", season: "december" };
	const offer = {
		actions: {
			dismiss: () => app.calls.push("dismissed"),
			open: () => undefined,
			show: () => {
				app.calls.push("shown");
				return Promise.resolve({ ...due, offerId: "offer" });
			},
		},
		state: { due, safeguardActive: false },
	};
	return { useGiftOffer: () => offer };
});

const kind = (name: string) => ({
	fromLink: () => undefined,
	fromReferrer: () => undefined,
	name,
	openPath: (value: string) => `/${name}/${value}`,
});
const KINDS = [kind("gift"), kind("kit")];
const [GIFT, KIT] = KINDS as [ReturnType<typeof kind>, ReturnType<typeof kind>];
const isSheet = (path: string) => path !== "/today";

async function load() {
	const [host, links, openers, opener, prompts, mount] = await Promise.all([
		import("./gift-offer-host"),
		import("@/lib/pending-links/pending-links"),
		import("@/lib/pending-links/link-openers"),
		import("@/lib/pending-links/pending-links-opener"),
		import("@/lib/pending-links/link-prompts"),
		import("@/lib/test/mount-hook"),
	]);
	return { ...host, ...links, ...openers, ...opener, ...prompts, ...mount };
}
let m: Awaited<ReturnType<typeof load>>;

/** As `hosts.ts` mounts it. */
function Offer() {
	return createElement(m.GiftOfferHost, {
		isPresented: isSheet,
		linkFirst: m.useLinkOpensFirst(KINDS),
		uncovered: true,
	});
}

function land() {
	const node = () =>
		createElement(
			Fragment,
			null,
			createElement(Offer),
			createElement(m.PendingLinksOpener, {
				isPresented: isSheet,
				kinds: KINDS,
				uncovered: true,
			})
		);
	const tree = m.renderTree(node());
	/** The app moves to `path`; what the server was told once any answer landed. */
	const at = async (path: string) => {
		app.path = path;
		tree.rerender(node());
		await Promise.resolve();
		tree.rerender(node());
		return [...app.calls];
	};
	return { at, leave: tree.unmount };
}

describe("the gift offer and a link that opens by itself", () => {
	beforeAll(async () => {
		// Files share a module graph: load these with this file's fakes, for it alone.
		vi.resetModules();
		m = await load();
	});
	afterAll(() => vi.resetModules());
	beforeEach(() => {
		m.resetPendingLinksForTest();
		app.calls = [];
		app.opened = [];
		app.path = "/today";
		for (const each of KINDS) {
			m.setLinkOpener(each, (open) => {
				const path =
					open.type === "prompt" ? `/${each.name}` : each.openPath(open.value);
				app.opened.push(path);
				return path;
			});
		}
	});

	it("shows at once with no link on its way", async () => {
		const { at, leave } = land();
		expect(await at("/today")).toEqual(["shown"]);
		leave();
	});

	it("waits for a prompt that's due, then for its sheet to go, and isn't dismissed by it", async () => {
		m.setLinkOpener(KIT, () => "/kit", false);
		m.noteLinkPromptDue(KIT);
		const { at, leave } = land();
		// The server hasn't said whether the prompt may show.
		expect(await at("/today")).toEqual([]);
		m.setLinkOpener(KIT, () => "/kit", true);
		// Taken, and its sheet is still on its way up.
		expect(await at("/today")).toEqual([]);
		expect(m.linkPromptDue(KIT)).toBe(false);
		expect(await at("/kit")).toEqual([]);
		expect(await at("/today")).toEqual(["shown"]);
		leave();
	});

	it("waits for a kept link the same way", async () => {
		m.keepLink(GIFT, "abc", "typed");
		const { at, leave } = land();
		expect(app.opened).toEqual(["/gift/abc"]);
		expect(await at("/today")).toEqual([]);
		expect(await at("/gift/abc")).toEqual([]);
		expect(await at("/today")).toEqual(["shown"]);
		leave();
	});

	it("shows once a prompt that's due is dropped", async () => {
		m.setLinkOpener(KIT, () => "/kit", false);
		m.noteLinkPromptDue(KIT);
		const { at, leave } = land();
		expect(await at("/today")).toEqual([]);
		m.noteLinkAsked(KIT);
		expect(await at("/today")).toEqual(["shown"]);
		leave();
	});
});
