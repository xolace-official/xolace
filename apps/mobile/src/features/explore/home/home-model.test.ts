import { describe, expect, it } from "vitest";
import { FRESH } from "@/features/explore/dev/home-fixtures";
import { fromTrack, isLocked, itemLabel, itemMeta } from "./home-model";

const ENDS_PLUS_LOCKED = /Xolace\+, locked$/;

describe("the lock", () => {
	it("is only a free listener's, and only on Xolace+", () => {
		expect(isLocked({ plus: true }, true)).toBe(true);
		expect(isLocked({ plus: true }, false)).toBe(false);
		expect(isLocked({ plus: false }, true)).toBe(false);
	});

	it("counts New's tracks, which carry no `plus`, as Xolace+", () => {
		const item = fromTrack(FRESH[0]);
		expect(item.plus).toBe(true);
		expect(itemLabel(item, itemMeta(item), true)).toMatch(ENDS_PLUS_LOCKED);
	});
});
