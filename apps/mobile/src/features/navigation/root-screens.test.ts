import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT_SCREENS } from "@/features/navigation/root-screens";

const PROTECTED = path.resolve(import.meta.dirname, "../../app/(protected)");

const ROUTE_FILES = [".tsx", ".ios.tsx", ".android.tsx", ".native.tsx"];

const routeExists = (name: string) =>
	ROUTE_FILES.some(
		(ext) =>
			existsSync(path.join(PROTECTED, `${name}${ext}`)) ||
			existsSync(path.join(PROTECTED, name, `_layout${ext}`))
	);

describe("ROOT_SCREENS", () => {
	it("names only routes that exist under (protected)", () => {
		const missing = ROOT_SCREENS.map((s) => s.name).filter(
			(name) => !routeExists(name)
		);
		expect(missing).toEqual([]);
	});

	it("lists each route once, apart from the two the layout lists itself", () => {
		const names = ROOT_SCREENS.map((s) => s.name);
		const repeated = names.filter((name, i) => names.indexOf(name) !== i);
		expect(repeated).toEqual([]);
		expect(names).not.toContain("index");
		expect(names).not.toContain("(tabs)");
	});
});

/** The screens whose words are the user's own (spec #1135, story 26). */
const BLOCKED = [
	"chat/[conversationId]", // peer chat
	"check-in", // check-ins
	"letters/read/[id]", // letters, reading
	"letters/write", // letters, writing
	"reflect", // reflecting: writing and the mirror
	"remember", // memory
	"remember-topic", // memory
	"session-end", // the session-end recap
	"session-follow-up", // follow-ups
	"talk", // Talk: thread and live call
	"voice-vent", // venting
];

/** Never blocked, even over a blocked screen: crisis help and every share screen (stories 27, 28). */
const ALWAYS_ALLOWED = [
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

	it("always allows crisis resources and every share screen", () => {
		for (const name of ALWAYS_ALLOWED) {
			expect(ROOT_SCREENS.find((s) => s.name === name)?.capture).toBe(
				"allowed"
			);
		}
	});

	it("makes every screen choose", () => {
		const unchosen = ROOT_SCREENS.filter(
			(s) => !["blocked", "follows", "allowed"].includes(s.capture)
		).map((s) => s.name);
		expect(unchosen).toEqual([]);
	});
});
