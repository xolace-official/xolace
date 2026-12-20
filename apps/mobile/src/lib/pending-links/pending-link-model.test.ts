import { describe, expect, it } from "vitest";
import {
	type LinkKind,
	linkRoute,
	mayOpenLink,
	pendingOpen,
	referrerLink,
	referrerValue,
} from "./pending-link-model";

/** Two kinds, as a gift and a second kind would plug in. */
const kind = (name: string): LinkKind => ({
	fromLink: (path) => new RegExp(`^/${name}/(\\w+)$`).exec(path)?.[1],
	fromReferrer: (referrer) => referrerValue(referrer, name),
	name,
	openPath: (value) => `/${name}/${value}`,
});
const KINDS = [kind("gift"), kind("other")];

describe("linkRoute", () => {
	it("hands a link to the kind that reads it", () => {
		expect(linkRoute(KINDS, "/other/abc", () => false)).toEqual({
			keep: "abc",
			kind: "other",
			path: "/",
		});
	});

	it("opens it now only when that kind can open", () => {
		const canOpen = (name: string) => name === "other";
		expect(linkRoute(KINDS, "/other/abc", canOpen)).toEqual({
			opened: "other",
			path: "/other/abc",
		});
		expect(linkRoute(KINDS, "/gift/abc", canOpen)).toEqual({
			keep: "abc",
			kind: "gift",
			path: "/",
		});
	});

	it("leaves a link no kind reads alone", () => {
		expect(linkRoute(KINDS, "xolace://talk", () => true)).toEqual({
			path: "xolace://talk",
		});
	});
});

describe("referrerLink", () => {
	it("finds the kind the install referrer carries", () => {
		expect(referrerLink(KINDS, "utm_content=other_abc")).toEqual({
			kind: "other",
			value: "abc",
		});
		expect(referrerLink(KINDS, "gift_abc")).toEqual({
			kind: "gift",
			value: "abc",
		});
	});

	it("finds nothing in an organic install or no referrer", () => {
		expect(
			referrerLink(KINDS, "utm_source=google-play&utm_medium=organic")
		).toBe(undefined);
		expect(referrerLink(KINDS, null)).toBe(undefined);
	});
});

describe("referrerValue", () => {
	it("reads only its own prefix, as a whole parameter value", () => {
		expect(referrerValue("gift_ab-12", "gift")).toBe("ab-12");
		expect(referrerValue("x=regift_ab12", "gift")).toBe(undefined);
		expect(referrerValue("other_ab12", "gift")).toBe(undefined);
	});
});

describe("pendingOpen", () => {
	it("a kept value wins over the after-onboarding prompt", () => {
		expect(
			pendingOpen({ origin: "referrer", promptDue: true, value: "K7QX-29PM" })
		).toEqual({ origin: "referrer", type: "link", value: "K7QX-29PM" });
	});

	it("prompts once onboarding finished with none kept", () => {
		expect(
			pendingOpen({ origin: "link", promptDue: true, value: null })
		).toEqual({
			type: "prompt",
		});
	});

	it("opens nothing otherwise", () => {
		expect(pendingOpen({ origin: "link", promptDue: false, value: null })).toBe(
			null
		);
	});
});

describe("mayOpenLink", () => {
	const at = (pathname: string, openedAt: string | null = null) =>
		mayOpenLink({ openedAt, pathname, presented: false, uncovered: true });

	it("opens once the app is uncovered, past the landing, with no sheet up", () => {
		expect(at("/today")).toBe(true);
		expect(at("/")).toBe(false);
		expect(
			mayOpenLink({
				openedAt: null,
				pathname: "/today",
				presented: true,
				uncovered: true,
			})
		).toBe(false);
		expect(
			mayOpenLink({
				openedAt: null,
				pathname: "/today",
				presented: false,
				uncovered: false,
			})
		).toBe(false);
	});

	it("waits where it last opened one, until that screen has shown", () => {
		expect(at("/today", "/today")).toBe(false);
		expect(at("/you", "/today")).toBe(true);
	});
});
