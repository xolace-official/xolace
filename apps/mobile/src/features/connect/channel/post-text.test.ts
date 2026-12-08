import { describe, expect, it } from "vitest";
import { isOpenableLink, postLinks, splitPost } from "./post-text";

describe("splitPost", () => {
	it("takes a short first paragraph over more as the title", () => {
		expect(
			splitPost(
				"A new Lantern hub is open\n\nEight short reads on sleep, written with people who've been up at 3am too."
			)
		).toEqual({
			body: "Eight short reads on sleep, written with people who've been up at 3am too.",
			title: "A new Lantern hub is open",
		});
	});

	it("keeps a paragraph with a link in the body, where the link can be tapped", () => {
		for (const first of [
			"Read [the note](https://xolace.app/note)",
			"New at https://xolace.app/lantern",
		]) {
			expect(splitPost(`${first}\n\nmore`)).toEqual({
				body: `${first}\n\nmore`,
				title: null,
			});
		}
	});
});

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

	it("leaves out links a post won't open", () => {
		expect(
			postLinks("[call](tel:988), [app](xolace://x) and [site](https://a.co)")
		).toEqual([{ url: "https://a.co", words: "site" }]);
	});
});
