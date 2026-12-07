import { describe, expect, it } from "vitest";
import { screenName } from "./screen-name";

const LETTER_ID = "k57ah2mk2gpx4bh4x7zm8j3c9h7v2yq1";

describe("screenName", () => {
	it("never names a letter id among the letters screens", () => {
		const paths = [
			"/letters",
			"/letters/write",
			"/letters/report",
			`/letters/read/${LETTER_ID}`,
		];
		for (const path of paths) {
			expect(screenName(path)).not.toContain(LETTER_ID);
		}
	});
});
