import { describe, expect, it } from "vitest";
import { isOpenableLink } from "./post-text";

describe("isOpenableLink", () => {
	it("opens the web and email, nothing else", () => {
		for (const url of [
			"https://a.co",
			"http://a.co",
			"mailto:hi@a.co",
			"HTTPS://A.CO",
		]) {
			expect(isOpenableLink(url)).toBe(true);
		}
		for (const url of [
			"tel:988",
			"sms:741741",
			"javascript:alert(1)",
			"xolace://dev",
			"a.co",
		]) {
			expect(isOpenableLink(url)).toBe(false);
		}
	});
});
