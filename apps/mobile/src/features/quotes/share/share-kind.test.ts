import { describe, expect, it } from "vitest";
import { canShareVideo, shareKindOf } from "./share-kind";

const loop = {
	kind: "loop",
	videoUrl: "https://cdn.test/loops/hearth.mp4",
} as const;

describe("shareKindOf", () => {
	it("keeps the still without the module (Android, an older build)", () => {
		expect(shareKindOf(loop, "video", false)).toBe("still");
		expect(canShareVideo(loop, false)).toBe(false);
	});
	it("keeps the still on a loop with no video", () => {
		expect(
			shareKindOf({ kind: "loop", videoUrl: undefined }, "video", true)
		).toBe("still");
	});
});
