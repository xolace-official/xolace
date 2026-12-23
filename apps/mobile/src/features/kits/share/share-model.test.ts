import { describe, expect, it } from "vitest";
import { KIT_PAGE } from "../copy";
import { KIT_SUBMIT } from "../submit/copy";
import { KIT_SHARE } from "./copy";
import { fixRefusalLine } from "./share-model";

describe("fixRefusalLine", () => {
	it("says why a fix didn't go to the team, and never that it's about the shelf", () => {
		expect(fixRefusalLine("one_waiting")).toBe(
			KIT_SUBMIT.blocked.one_waiting.body
		);
		expect(fixRefusalLine("content_unavailable")).toBe(
			KIT_SUBMIT.blocked.content_unavailable.body
		);
		expect(fixRefusalLine("too_many")).toBe(KIT_SUBMIT.say.too_many);
		expect(fixRefusalLine("content")).toBe(KIT_SHARE.content);
		expect(fixRefusalLine("closed")).toBe(KIT_PAGE.closed);
	});
});
