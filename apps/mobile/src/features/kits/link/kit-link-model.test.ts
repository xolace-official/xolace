import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
	KIT_LINK,
	kitFromLink,
	kitFromPaste,
	kitFromReferrer,
	kitLinkHref,
} from "./kit-link-model";

const ID = "k3x9p2m7q1w8e5r4t6y0u2i9";

describe("a kit's share link", () => {
	it("is read from the app's scheme and the web app's host, whatever follows it", () => {
		expect(kitFromLink(`xolace://kit/${ID}`)).toBe(ID);
		expect(kitFromLink(`/kit/${ID}`)).toBe(ID);
		expect(kitFromLink(`https://app.xolaceinc.com/kit/${ID}/?s=1`)).toBe(ID);
		expect(kitFromReferrer(`utm_content%3Dkit_${ID}`)).toBe(ID);
	});

	it("is never read from another site, another path or an id no link has", () => {
		expect(kitFromLink(`https://evil.example/kit/${ID}`)).toBeUndefined();
		expect(
			kitFromLink(`https://app.xolaceinc.com.evil.example/kit/${ID}`)
		).toBeUndefined();
		expect(kitFromLink(`xolace://kits/${ID}`)).toBeUndefined();
		expect(kitFromLink(`xolace://kit/${ID}/more`)).toBeUndefined();
		expect(kitFromLink("xolace://kit/exam-night")).toBeUndefined();
		expect(
			kitFromLink("xolace://kit/..%2Fsettings%2Faccount0")
		).toBeUndefined();
		expect(kitFromReferrer("gift_K7QX29PM")).toBeUndefined();
	});

	it("is found in what someone pasted, and nothing else is", () => {
		const url = `https://app.xolaceinc.com/kit/${ID}`;
		expect(kitFromPaste(`${url}\n`)).toBe(ID);
		expect(kitFromPaste(`Try this one: ${url} it helped me`)).toBe(ID);
		for (const text of [`(${url})`, `${url}, it helped.`, `Kit:${url}!`]) {
			expect(kitFromPaste(text), text).toBe(ID);
		}
		expect(kitFromPaste(`xolace://kit/${ID}`)).toBe(ID);
		for (const other of ["https://evil.example", "foo://", "xolace.evil://"]) {
			expect(kitFromPaste(`${other}/kit/${ID}`), other).toBeUndefined();
			expect(kitFromPaste(`${other}kit/${ID}`), other).toBeUndefined();
		}
		expect(
			kitFromPaste(
				`https://evil.example/?u=https://app.xolaceinc.com/kit/${ID}`
			)
		).toBeUndefined();
		expect(kitFromPaste(ID)).toBeUndefined();
	});

	it("goes to the kit's real route, at the very path the opener watches for", () => {
		const { params, pathname } = kitLinkHref(ID, "paste");
		const route = `../../../app/(protected)${pathname}.tsx`;
		expect(existsSync(path.resolve(import.meta.dirname, route))).toBe(true);
		// `usePathname` fills each `[param]`, and shows no group and no query.
		expect(KIT_LINK.openPath(ID)).toBe(
			pathname.replace("[shareId]", params.shareId)
		);
	});
});
