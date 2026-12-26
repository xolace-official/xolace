import { describe, expect, it } from "vitest";
import { fitSheet, type RootScreen } from "@/lib/root-screen";
import { privateScreensShown } from "./private-screens";

const REGISTRY: readonly RootScreen[] = [
	{ capture: "blocked", name: "talk" },
	{ capture: "blocked", name: "chat/[conversationId]" },
	{
		capture: "blocked",
		name: "check-in",
		options: () => ({ presentation: "modal" }),
	},
	{ capture: "follows", name: "talk-style", options: fitSheet },
	{ capture: "follows", name: "quotes/index" },
	{ capture: "follows", name: "kindling" },
	{ capture: "allowed", name: "crisis-resources" },
	{
		capture: "allowed",
		name: "badge-share",
		options: { presentation: "transparentModal" },
	},
];

type Stack = NonNullable<Parameters<typeof privateScreensShown>[0]>;
type Route = Stack["routes"][number];

/** The root navigation state as expo-router 58 gives it: the app's stack inside `__root`. */
const rooted = (group: Route): Stack => ({
	index: 0,
	routes: [
		{
			key: "root",
			name: "__root",
			state: { index: 0, routes: [group] },
		},
	],
});

/** These routes in the (protected) stack, last on top. */
const shown = (routes: Route[], index = routes.length - 1) =>
	rooted({ key: "protected", name: "(protected)", state: { index, routes } });

const r = (name: string, key = `${name}-1`): Route => ({ key, name });

describe("privateScreensShown", () => {
	it("gives a blocked screen on top its own key", () => {
		expect(
			privateScreensShown(shown([r("(tabs)"), r("talk")]), REGISTRY).keys
		).toEqual(["talk-1"]);
	});

	it("holds a blocked screen beneath the top one, which may be sliding in or held mid back swipe", () => {
		expect(
			privateScreensShown(shown([r("talk"), r("quotes/index")]), REGISTRY).keys
		).toEqual(["talk-1"]);
		// A nested stack with no entry (settings) shows the same way.
		expect(
			privateScreensShown(shown([r("talk"), r("settings")]), REGISTRY).keys
		).toEqual(["talk-1"]);
	});

	it("lets go beneath crisis help at once, so it can always be captured", () => {
		expect(
			privateScreensShown(shown([r("talk"), r("crisis-resources")]), REGISTRY)
		).toEqual({ allowedOnShow: true, keys: [] });
	});

	it("never blocks beneath an allowed screen, even a see-through one", () => {
		expect(
			privateScreensShown(shown([r("talk"), r("badge-share")]), REGISTRY)
		).toEqual({ allowedOnShow: true, keys: [] });
		expect(
			privateScreensShown(
				shown([r("talk"), r("crisis-resources"), r("check-in")]),
				REGISTRY
			)
		).toEqual({ allowedOnShow: true, keys: ["check-in-1"] });
	});

	it("walks another root group, and a stack in it whose screens the registry names", () => {
		const registry: readonly RootScreen[] = [
			{ capture: "blocked", name: "saved-chats/[conversationId]" },
			{ capture: "allowed", name: "need-help" },
		];
		const chats = (...names: string[]): Route => ({
			key: "chats",
			name: "saved-chats",
			state: { routes: names.map((name) => r(name)) },
		});
		const offline = (...routes: Route[]) =>
			privateScreensShown(
				rooted({
					key: "offline",
					name: "(cant-reach)",
					state: { routes: [r("index"), ...routes] },
				}),
				registry,
				"(cant-reach)"
			);
		expect(offline(chats("index")).keys).toEqual([]);
		expect(offline(chats("index", "[conversationId]")).keys).toEqual([
			"[conversationId]-1",
		]);
		expect(offline(chats("index", "[conversationId]"), r("need-help"))).toEqual(
			{ allowedOnShow: true, keys: [] }
		);
	});
});
