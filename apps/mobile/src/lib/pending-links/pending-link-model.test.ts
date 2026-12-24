import { describe, expect, it } from "vitest";
import {
	type LinkKind,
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
});

describe("referrerValue", () => {
	it("reads only its own prefix, as a whole parameter value", () => {
		expect(referrerValue("gift_ab-12", "gift")).toBe("ab-12");
		expect(referrerValue("x=regift_ab12", "gift")).toBe(undefined);
		expect(referrerValue("other_ab12", "gift")).toBe(undefined);
	});
});
