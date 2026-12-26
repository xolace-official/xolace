import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OBSERVE_FILTERED_PARAMS, screenName } from "./screen-name";

const DYNAMIC_SEGMENT = /^\[(?:\.\.\.)?([^\]]+)\]/;

const LETTER_ID = "k57ah2mk2gpx4bh4x7zm8j3c9h7v2yq1";

const LETTERS_ROUTES = join(
	import.meta.dirname,
	"..",
	"app",
	"(protected)",
	"letters"
);

function letterRouteParams(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const param = DYNAMIC_SEGMENT.exec(entry.name)?.[1];
		const own = param ? [param] : [];
		return entry.isDirectory()
			? [...own, ...letterRouteParams(join(dir, entry.name))]
			: own;
	});
}

describe("screenName", () => {
	it("reports a letter's reader by its route pattern, never its id", () => {
		expect(screenName(`/letters/read/${LETTER_ID}`)).toBe("/letters/read/[id]");
		expect(screenName(`/letters/read/${LETTER_ID}/`)).toBe(
			"/letters/read/[id]"
		);
	});

	it("never says which kit was opened, or whose piece played from one", () => {
		const id = "r17dw31t3b6jpka0cyzhp0qj9d8mkts8";
		expect(screenName(`/kits/${id}`)).toBe("/kits/[kitId]");
		expect(screenName(`/pieces/${id}`)).toBe("/pieces/[id]");
		expect(screenName("/kits/make/item")).toBe("/kits/make/item");
		expect(screenName("/pieces/compose")).toBe("/pieces/compose");
		expect(screenName("/kit/k3x9p2m7q1w8e5r4t6y0u2i9")).toBe("/kit/[shareId]");
		for (const param of ["kitId", "shareId", "installId", "itemKey"]) {
			expect(OBSERVE_FILTERED_PARAMS).toContain(param);
		}
	});

	it("never says which chat was opened from this phone's copy", () => {
		expect(screenName(`/saved-chats/${LETTER_ID}`)).toBe(
			"/saved-chats/[conversationId]"
		);
		expect(screenName("/saved-chats")).toBe("/saved-chats");
		expect(OBSERVE_FILTERED_PARAMS).toContain("conversationId");
	});

	it("says nothing of a kit being reported", () => {
		expect(screenName("/kits/report")).toBeNull();
	});
});

describe("OBSERVE_FILTERED_PARAMS", () => {
	it("filters every param the letters routes carry in their path", () => {
		const params = letterRouteParams(LETTERS_ROUTES);
		expect(params).toContain("id");
		for (const param of params) {
			expect(OBSERVE_FILTERED_PARAMS).toContain(param);
		}
	});
});
