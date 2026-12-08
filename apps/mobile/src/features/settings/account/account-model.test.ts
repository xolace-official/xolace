import { describe, expect, it } from "vitest";
import {
	nameError,
	signInOf,
	spaceUnchanged,
} from "@/features/settings/account/account-model";

describe("signInOf", () => {
	it("finds Apple or Google among any of Clerk's external accounts", () => {
		expect(signInOf(["oauth_apple"])).toBe("apple");
		expect(signInOf(["oauth_google"])).toBe("google");
		expect(signInOf(["oauth_github", "oauth_google"])).toBe("google");
	});
});

describe("nameError", () => {
	it("is empty when the name can be saved", () => {
		expect(nameError("space", "Haven")).toBe("");
		expect(nameError("name", "Wren 🌿")).toBe("");
	});
});

describe("the space's name", () => {
	it("saving the dialog as it opened writes nothing (an unnamed space isn't named Ember)", () => {
		expect(spaceUnchanged(null, "Ember", "Ember")).toBe(true);
		expect(spaceUnchanged("Haven", "Haven", "Ember")).toBe(true);
		expect(spaceUnchanged(null, "Haven", "Ember")).toBe(false);
		expect(spaceUnchanged("Haven", "Ember", "Ember")).toBe(false);
	});
});
