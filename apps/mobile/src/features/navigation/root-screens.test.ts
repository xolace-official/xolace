import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { offlineScreens } from "@/features/chat/saved/screens";
import { ROOT_SCREENS } from "@/features/navigation/root-screens";
import { type ScreenContext, screenOptions } from "@/lib/root-screen";
import { privateScreensShown } from "@/lib/screen-privacy/private-screens";

const PROTECTED = path.resolve(import.meta.dirname, "../../app/(protected)");

/** A route file: `.js`, `.jsx`, `.ts` or `.tsx`, with or without a platform suffix. */
const ROUTE_FILE = /^([^_+].*?)(\.(ios|android|native|web))?\.[jt]sx?$/;

describe("ROOT_SCREENS", () => {
	it("names only routes that exist under (protected)", () => {
		const routes = routeNames(PROTECTED);
		const missing = ROOT_SCREENS.map((s) => s.name).filter(
			(name) => !routes.includes(name)
		);
		expect(missing).toEqual([]);
	});
});

describe("offlineScreens", () => {
	it("gives an offline chat and crisis help what they have signed in", () => {
		const captureOf = (name: string) =>
			ROOT_SCREENS.find((screen) => screen.name === name)?.capture;
		expect(offlineScreens).toEqual([
			{
				capture: captureOf("chat/[conversationId]"),
				name: "saved-chats/[conversationId]",
			},
			{ capture: captureOf("crisis-resources"), name: "need-help" },
		]);
	});

	it("names routes that exist", () => {
		for (const { name } of offlineScreens) {
			expect(
				existsSync(path.resolve(PROTECTED, `../(cant-reach)/${name}.tsx`))
			).toBe(true);
		}
	});
});

/**
 * Each route's name in the (protected) stack. A folder with a layout is one route, its own
 * stack: the screens inside it (settings' pages, each tab's, crisis resources') are never
 * listed here and can't be blocked, since screen privacy walks only this stack.
 */
function routeNames(dir: string, prefix = ""): string[] {
	return readdirSync(dir).flatMap((entry) => {
		const full = path.join(dir, entry);
		if (statSync(full).isDirectory()) {
			const nested = readdirSync(full).some((f) => f.startsWith("_layout."));
			return nested ? [prefix + entry] : routeNames(full, `${prefix}${entry}/`);
		}
		const route = entry.match(ROUTE_FILE);
		return route ? [prefix + route[1]] : [];
	});
}

/**
 * Routes with no entry, which block nothing: the layout lists `(tabs)`, `dev` and `index`
 * itself, and `settings` is a nested stack on the stack's defaults (a full screen).
 */
const UNLISTED = ["(tabs)", "dev", "index", "settings"];

/** The screens whose words are the user's own (spec #1135, story 26). */
const BLOCKED = [
	"chat/[conversationId]", // peer chat
	"chat/report", // what someone in a chat did, in their words
	"check-in", // check-ins
	"kits/appeal", // what they tell the team about a kit it turned down
	"kits/edit-item", // a kit item in their own words: memory
	"kits/make", // making a kit from their own tools: memory, in their words
	"kits/submit", // their kit before it's public, with the words to change in it
	"letters/read/[id]", // letters, reading
	"letters/write", // letters, writing
	"moments/index", // the Moments list: past feelings and lines quoted from them
	"moments/session/[id]", // a past session: what you said, the mirror, the Talk thread
	"reflect", // reflecting: writing and the mirror
	"remember", // memory
	"remember-topic", // memory
	"session-end", // the session-end recap
	"session-follow-up", // follow-ups
	"talk", // Talk: thread and live call
	"voice-vent", // venting
];

/**
 * Never blocked, even over a blocked screen: crisis help and every share screen (stories
 * 27, 28). An allowed screen ends the walk, so it lets go of the screen beneath: pinned
 * exactly, so no sheet over Talk turns allowed by accident.
 */
const ALLOWED = [
	"badge-share", // badges
	"crisis-resources",
	"library/[slug]", // Lantern
	"quotes/archive", // kept posters
	"quotes/index", // quotes and their posters
];

describe("ROOT_SCREENS capture while the app lock is on", () => {
	it("blocks exactly the agreed screens", () => {
		const blocked = ROOT_SCREENS.filter((s) => s.capture === "blocked").map(
			(s) => s.name
		);
		expect(blocked.sort()).toEqual(BLOCKED);
	});

	it("allows exactly crisis resources and every share screen", () => {
		const allowed = ROOT_SCREENS.filter((s) => s.capture === "allowed").map(
			(s) => s.name
		);
		expect(allowed.sort()).toEqual(ALLOWED);
	});

	// Screen privacy reads presentations with a stand-in context (`private-screens.ts`).
	it("presents each screen the same way in every context", () => {
		const plain: ScreenContext = {
			background: "",
			liquidGlass: false,
			reducedMotion: false,
			surface: "",
		};
		const other: ScreenContext = {
			background: "black",
			liquidGlass: true,
			reducedMotion: true,
			surface: "white",
		};
		const changes = ROOT_SCREENS.filter(
			(s) =>
				screenOptions(s, plain)?.presentation !==
				screenOptions(s, other)?.presentation
		).map((s) => s.name);
		expect(changes).toEqual([]);
	});

	it("gives every route of the stack a choice, so a new one can't skip it", () => {
		const listed = new Set(ROOT_SCREENS.map((s) => s.name));
		const unlisted = [...new Set(routeNames(PROTECTED))].filter(
			(name) => !listed.has(name)
		);
		expect(unlisted.sort()).toEqual(UNLISTED);
	});

	it("holds the real stacks' blocks: a follow-up over its recap holds both", () => {
		const signedIn = (...names: string[]) => ({
			routes: [
				{
					key: "protected",
					name: "(protected)",
					state: {
						routes: names.map((name, i) => ({ key: `${name}-${i}`, name })),
					},
				},
			],
		});
		expect(
			privateScreensShown(
				signedIn("(tabs)", "session-end", "session-follow-up"),
				ROOT_SCREENS
			).keys
		).toEqual(["session-follow-up-2", "session-end-1"]);
		expect(
			privateScreensShown(
				signedIn("(tabs)", "talk", "crisis-resources"),
				ROOT_SCREENS
			).keys
		).toEqual([]);
	});
});
