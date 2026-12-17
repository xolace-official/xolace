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

	it("gives nothing for a screen that isn't blocked", () => {
		expect(
			privateScreensShown(shown([r("(tabs)"), r("quotes/index")]), REGISTRY)
				.keys
		).toEqual([]);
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

	it("lets a second full screen hide a blocked one", () => {
		expect(
			privateScreensShown(
				shown([r("talk"), r("quotes/index"), r("kindling")]),
				REGISTRY
			).keys
		).toEqual([]);
		expect(
			privateScreensShown(
				shown([r("talk"), r("settings"), r("kindling")]),
				REGISTRY
			).keys
		).toEqual([]);
	});

	it("lets go beneath crisis help at once, so it can always be captured", () => {
		expect(
			privateScreensShown(shown([r("talk"), r("crisis-resources")]), REGISTRY)
		).toEqual({ allowedOnShow: true, keys: [] });
	});

	it("keeps a blocked screen beneath a sheet that follows it", () => {
		expect(
			privateScreensShown(shown([r("talk"), r("talk-style")]), REGISTRY).keys
		).toEqual(["talk-1"]);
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

	it("says no allowed screen is on show when none is", () => {
		expect(
			privateScreensShown(shown([r("talk"), r("quotes/index")]), REGISTRY)
				.allowedOnShow
		).toBe(false);
	});

	it("gives each blocked screen on show its own key", () => {
		expect(
			privateScreensShown(shown([r("talk"), r("check-in")]), REGISTRY).keys
		).toEqual(["check-in-1", "talk-1"]);
	});

	it("tells two open chats apart, and leaves out one hidden beneath a full screen", () => {
		const chats = [
			r("chat/[conversationId]", "chat-a"),
			r("chat/[conversationId]", "chat-b"),
		];
		expect(privateScreensShown(shown(chats), REGISTRY).keys).toEqual([
			"chat-b",
			"chat-a",
		]);
		expect(
			privateScreensShown(shown([...chats, r("talk-style")]), REGISTRY).keys
		).toEqual(["chat-b"]);
	});

	it("reads the top from the stack's index, and the last route when it has none", () => {
		expect(
			privateScreensShown(shown([r("talk"), r("quotes/index")], 0), REGISTRY)
				.keys
		).toEqual(["talk-1"]);
		const partial = rooted({
			key: "protected",
			name: "(protected)",
			state: { routes: [r("(tabs)"), r("talk")] },
		});
		expect(privateScreensShown(partial, REGISTRY).keys).toEqual(["talk-1"]);
	});

	it("gives nothing outside the signed-in app, or before its stack exists", () => {
		const firstRun = rooted({ key: "first-run", name: "(first-run)" });
		expect(privateScreensShown(firstRun, REGISTRY).keys).toEqual([]);
		expect(
			privateScreensShown(rooted({ key: "p", name: "(protected)" }), REGISTRY)
				.keys
		).toEqual([]);
		expect(privateScreensShown(undefined, REGISTRY).keys).toEqual([]);
	});
});
