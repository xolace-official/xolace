import { describe, expect, it } from "vitest";
import { kitFromLink, kitFromReferrer } from "./kit-link-model";

const ID = "k3x9p2m7q1w8e5r4t6y0u2i9";

describe("a kit's share link", () => {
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
});
