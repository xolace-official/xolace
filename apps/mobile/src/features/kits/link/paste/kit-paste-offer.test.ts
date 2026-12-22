import { getFunctionName } from "convex/server";
import { createElement, Fragment, type ReactNode, useEffect } from "react";
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";

/** The phone, the router and the server, as the app sees them. */
const app = vi.hoisted(() => ({
	canPaste: true,
	/** "Have a gift code?" as last drawn. */
	giftSheet: null as { autoFocus?: boolean; paste: boolean } | null,
	isPad: false,
	/** "Got a kit link?" as last drawn. */
	kitSheet: null as {
		offered?: boolean;
		paste: (text: string) => void;
	} | null,
	opened: [] as string[],
	path: "/today",
	/** Where a sheet that isn't due sent them. */
	returned: [] as string[],
	server: { asksForLink: true, linksOpen: true } as Record<
		string,
		boolean | undefined
	>,
}));

vi.mock("react-native", () => ({
	Platform: {
		get isPad() {
			return app.isPad;
		},
		OS: "ios",
	},
}));
vi.mock("expo-router", () => {
	const router = {
		back: () => undefined,
		dismissTo: (href: string) => app.returned.push(href),
		push: (href: string | { params: object; pathname: string }) =>
			app.opened.push(
				typeof href === "string"
					? href
					: `${href.pathname} ${JSON.stringify(href.params)}`
			),
		replace: () => undefined,
	};
	const Stack = Object.assign(() => null, { Screen: () => null });
	return {
		router,
		Stack,
		useFocusEffect: (focused: () => void) => {
			useEffect(focused);
		},
		usePathname: () => app.path,
		useRouter: () => router,
	};
});
vi.mock("heroui-native", () => ({ useThemeColor: () => "white" }));
vi.mock("expo-clipboard", () => ({
	get isPasteButtonAvailable() {
		return app.canPaste;
	},
}));
vi.mock("convex/react", () => ({
	useQuery: (query: Parameters<typeof getFunctionName>[0], args: unknown) =>
		args === "skip"
			? undefined
			: app.server[getFunctionName(query).split(":")[1] ?? ""],
}));
vi.mock("@/lib/convex/use-query-now", () => ({
	HOUR_MS: 3_600_000,
	useQueryNow: () => 0,
}));
vi.mock("@/lib/announce", () => ({ announce: () => undefined }));
vi.mock("@/features/gifts/claim/enter/gift-code-sheet", () => ({
	GiftCodeSheet: (props: { autoFocus?: boolean; children?: ReactNode }) => {
		app.giftSheet = {
			autoFocus: props.autoFocus,
			paste: Boolean(props.children),
		};
		return null;
	},
}));
vi.mock("./paste-kit-link", () => ({
	KitLinkSheet: ({ kit }: { kit: NonNullable<typeof app.kitSheet> }) => {
		app.kitSheet = kit;
		return null;
	},
	PasteKitLinkRow: () => null,
}));

const KIT_ID = "k3x9p2m7q1w8e5r4t6y0u2i9";

async function load() {
	const [
		firstRun,
		host,
		giftHost,
		gift,
		links,
		opener,
		giftRoute,
		kitRoute,
		store,
	] = await Promise.all([
		import("@/app/(first-run)/_layout"),
		import("../kit-link-host"),
		import("@/features/gifts/link/gift-link-host"),
		import("@/features/gifts/link/pending-gift"),
		import("@/lib/pending-links/pending-links"),
		import("@/lib/pending-links/pending-links-opener"),
		import("@/app/(protected)/gift-code"),
		import("@/app/(protected)/kits/link"),
		import("@/store/store"),
	]);
	const { LINK_KINDS } = await import("@/features/navigation/link-kinds");
	const mount = await import("@/lib/test/mount-hook");
	return {
		...store,
		...host,
		...giftHost,
		...gift,
		...links,
		...opener,
		...mount,
		FirstRunLayout: firstRun.default,
		GiftCodeRoute: giftRoute.default,
		KitLinkRoute: kitRoute.default,
		LINK_KINDS,
	};
}
let m: Awaited<ReturnType<typeof load>>;

/** The signed-out screens show, and then whoever signs in leaves them. */
const passSignIn = () =>
	m.renderTree(createElement(m.FirstRunLayout)).unmount();

const isSheet = (path: string) =>
	path === "/gift-code" || path === "/kits/link" || path.startsWith("/gift/");

/** Signed in: the hosts, the opener and whichever sheet the app is on. */
function land(path = "/today") {
	const node = () =>
		createElement(
			Fragment,
			null,
			createElement(m.GiftLinkHost),
			createElement(m.KitLinkHost),
			createElement(m.PendingLinksOpener, {
				isPresented: isSheet,
				kinds: m.LINK_KINDS,
				uncovered: true,
			}),
			app.path === "/gift-code" ? createElement(m.GiftCodeRoute) : null,
			app.path === "/kits/link" ? createElement(m.KitLinkRoute) : null
		);
	app.path = path;
	const tree = m.renderTree(node());
	/** The app moves to `next` (or stays); what it has opened so far. */
	const at = (next: string) => {
		app.path = next;
		tree.rerender(node());
		return [...app.opened];
	};
	return { at, leave: tree.unmount };
}

describe("offering to paste a kit's link", () => {
	beforeAll(async () => {
		// Files share a module graph: load these with this file's fakes, for it alone.
		vi.resetModules();
		m = await load();
	});
	afterAll(() => vi.resetModules());
	beforeEach(() => {
		m.resetPendingLinksForTest();
		app.canPaste = true;
		app.isPad = false;
		app.returned = [];
		app.giftSheet = null;
		app.kitSheet = null;
		app.opened = [];
		app.server = { asksForLink: true, linksOpen: true };
		m.useAppStore.setState({ introSeen: false });
	});

	it("shows on the first landing after signing in to an account they had, and never again", () => {
		passSignIn();
		const { at, leave } = land();
		expect(app.opened).toEqual(["/kits/link"]);
		at("/kits/link");
		expect(app.kitSheet?.offered).toBe(true);
		// It stays while its sheet is up, though it's now noted as shown.
		at("/kits/link");
		expect(app.kitSheet?.offered).toBe(true);
		expect(at("/today")).toEqual(["/kits/link"]);

		at("/gift-code");
		expect(app.giftSheet).toEqual({ autoFocus: true, paste: false });
		leave();

		passSignIn();
		const again = land();
		expect(again.at("/today")).toEqual(["/kits/link"]);
		again.leave();
	});

	it("shares the gift prompt's sheet after onboarding, with no second sheet", () => {
		passSignIn();
		m.notePromptDue();
		const { at, leave } = land();
		expect(app.opened).toEqual(["/gift-code"]);
		at("/gift-code");
		expect(app.giftSheet).toEqual({ autoFocus: false, paste: true });
		expect(at("/today")).toEqual(["/gift-code"]);
		leave();
	});

	it("comes after the claim sheet of the gift they came for", () => {
		m.keepGiftCode("K7QX-29PM");
		passSignIn();
		const { at, leave } = land();
		const claim = '/gift/[code] {"code":"K7QX-29PM"}';
		expect(app.opened).toEqual([claim]);
		expect(at("/gift/K7QX-29PM")).toEqual([claim]);
		// Only on the landing, not over what the gift opened.
		expect(at("/you")).toEqual([claim]);
		expect(at("/today")).toEqual([claim, "/kits/link"]);
		leave();
	});

	it("opens the kit they paste, and isn't offered again", () => {
		passSignIn();
		const { at, leave } = land();
		at("/kits/link");
		app.kitSheet?.paste("what a day");
		expect(at("/today")).toEqual(["/kits/link"]);
		at("/kits/link");
		app.kitSheet?.paste(`https://app.xolaceinc.com/kit/${KIT_ID}`);
		const kit = `/kit/[shareId] {"origin":"paste","shareId":"${KIT_ID}"}`;
		expect(at("/today")).toEqual(["/kits/link", kit]);
		at(`/kit/${KIT_ID}`);
		expect(at("/today")).toEqual(["/kits/link", kit]);
		leave();
	});

	it("isn't offered to someone who was signed in already, whom a kit link reached, or without the system's button", () => {
		const signedInAlready = land();
		expect(app.opened).toEqual([]);
		signedInAlready.leave();

		m.routeKeepingLinks(m.LINK_KINDS, `xolace://kit/${KIT_ID}`);
		passSignIn();
		const cameByLink = land();
		expect(app.opened).toHaveLength(1);
		expect(app.opened[0]).toContain(KIT_ID);
		cameByLink.at(`/kit/${KIT_ID}`);
		expect(cameByLink.at("/today")).toHaveLength(1);
		cameByLink.leave();

		m.resetPendingLinksForTest();
		app.opened = [];
		app.canPaste = false;
		passSignIn();
		const noButton = land();
		expect(noButton.at("/today")).toEqual([]);
		noButton.leave();
	});

	it("isn't offered on an iPad, which has the system's button too", () => {
		app.isPad = true;
		passSignIn();
		const { at, leave } = land();
		expect(at("/today")).toEqual([]);
		at("/gift-code");
		expect(app.giftSheet).toEqual({ autoFocus: true, paste: false });
		leave();
	});

	it("isn't offered on an older install that signs back in, even after it replays its opening", () => {
		m.useAppStore.setState({ introSeen: true });
		passSignIn();
		const signedBackIn = land();
		expect(signedBackIn.at("/today")).toEqual([]);
		signedBackIn.leave();

		m.useAppStore.setState({ introSeen: false });
		passSignIn();
		const replayed = land();
		expect(replayed.at("/today")).toEqual([]);
		replayed.leave();
	});

	it("isn't offered by a link to either sheet when it isn't due", () => {
		const { at, leave } = land("/kits/link");
		expect(app.returned).toEqual(["/today"]);
		expect(app.kitSheet).toBe(null);
		at("/gift-code");
		expect(app.giftSheet).toEqual({ autoFocus: true, paste: false });
		leave();
	});

	it("comes on its own when the gift code sheet closes before the server's word", () => {
		passSignIn();
		m.notePromptDue();
		app.server.asksForLink = undefined;
		const { at, leave } = land();
		at("/gift-code");
		expect(app.giftSheet).toEqual({ autoFocus: false, paste: false });
		expect(at("/today")).toEqual(["/gift-code"]);
		app.server.asksForLink = true;
		expect(at("/today")).toEqual(["/gift-code", "/kits/link"]);
		at("/kits/link");
		expect(app.kitSheet?.offered).toBe(true);
		expect(at("/today")).toEqual(["/gift-code", "/kits/link"]);
		leave();
	});

	it("shows as soon as the server says it may", () => {
		passSignIn();
		app.server = {};
		const { at, leave } = land();
		expect(app.opened).toEqual([]);
		app.server = { asksForLink: true, linksOpen: true };
		expect(at("/today")).toEqual(["/kits/link"]);
		leave();
	});

	it("waits for the server's word, and is dropped if kits are off or a safeguard is on", () => {
		passSignIn();
		app.server.asksForLink = undefined;
		const { at, leave } = land();
		expect(app.opened).toEqual([]);
		app.server.asksForLink = false;
		expect(at("/today")).toEqual([]);
		// Kits come on, or the safeguard clears, days later.
		app.server.asksForLink = true;
		expect(at("/today")).toEqual([]);
		leave();
	});

	it("focuses the gift code only once there's no Paste button to cover", () => {
		passSignIn();
		app.server.asksForLink = undefined;
		const { at, leave } = land("/gift-code");
		expect(app.giftSheet).toEqual({ autoFocus: false, paste: false });
		app.server.asksForLink = false;
		at("/gift-code");
		expect(app.giftSheet).toEqual({ autoFocus: true, paste: false });
		leave();
	});
});
