import { describe, expect, it } from "vitest";
import { FRESH, HOUR, SHORT } from "@/features/explore/dev/home-fixtures";
import {
	fromTrack,
	isLocked,
	itemLabel,
	itemMeta,
	pickAt,
	pickPool,
	shelvesLoading,
} from "./home-model";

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

describe("Choose for me", () => {
	it("takes the hour's tracks then the short shelf, each once", () => {
		const pool = pickPool(HOUR.day, [
			...SHORT,
			{ kind: "track", plus: true, track: HOUR.day[0] },
		]);
		const keys = pool.map((p) => p.key);
		expect(new Set(keys).size).toBe(keys.length);
		expect(keys.slice(0, HOUR.day.length)).toEqual(HOUR.day.map((t) => t._id));
	});

	it("walks the pool, so a pick never repeats twice in a row", () => {
		const pool = pickPool(HOUR.day, SHORT);
		expect(pickAt(pool, 0)?.key).not.toBe(pickAt(pool, 1)?.key);
		expect(pickAt(pool, pool.length)?.key).toBe(pickAt(pool, 0)?.key);
		expect(pickAt([], 3)).toBeNull();
	});
});

describe("shelvesLoading", () => {
	const loaded = {
		featured: null,
		fresh: [],
		hour: HOUR.day,
		short: SHORT,
	};

	it("is false once every shelf has an answer, even an empty one", () => {
		expect(shelvesLoading(loaded)).toBe(false);
	});

	it("is true while any one shelf has no answer yet", () => {
		expect(shelvesLoading({ ...loaded, featured: undefined })).toBe(true);
		expect(shelvesLoading({ ...loaded, hour: undefined })).toBe(true);
		expect(shelvesLoading({ ...loaded, fresh: undefined })).toBe(true);
		expect(shelvesLoading({ ...loaded, short: undefined })).toBe(true);
	});
});
