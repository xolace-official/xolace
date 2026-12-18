import { describe, expect, it } from "vitest";
import { SUBJECTS } from "@/features/lantern/dev/fixtures";
import {
	continuePct,
	letterOffset,
	lettersWith,
	readMarkOf,
	subjectsList,
} from "@/features/lantern/lantern-model";

describe("the read mark", () => {
	it("is a Read chip once finished, even with a place stored", () => {
		expect(readMarkOf({ finished: true, position: 0.5 })).toEqual({
			kind: "read",
		});
	});

	it("is the partway line between nothing and the ceiling", () => {
		expect(readMarkOf({ finished: false, position: 0.4 })).toEqual({
			kind: "partway",
			share: 0.4,
		});
	});

	it("is nothing when unread, at 0, or at the ceiling", () => {
		expect(readMarkOf({ finished: false })).toBeNull();
		expect(readMarkOf({ finished: false, position: 0 })).toBeNull();
		expect(readMarkOf({ finished: false, position: 0.98 })).toBeNull();
		expect(readMarkOf({})).toBeNull();
	});
});

describe("continuePct", () => {
	it("never reads Continue as 0% or 100%", () => {
		expect(continuePct(0.001)).toBe(1);
		expect(continuePct(0.4)).toBe(40);
		expect(continuePct(0.999)).toBe(99);
	});
});

describe("A–Z", () => {
	const list = subjectsList(SUBJECTS);

	it("lists each letter before its subjects, A to Z", () => {
		expect(list.items.slice(0, 3)).toEqual([
			{ kind: "letter", letter: "A" },
			{ count: 3, kind: "subject", slug: "anxiety" },
			{ count: 1, kind: "subject", slug: "asking-for-help" },
		]);
		expect(list.headers.map((i) => list.items[i])).toHaveLength(
			lettersWith(SUBJECTS).size
		);
	});

	it("opens at a letter, or the top for none or an unknown one", () => {
		const l = list.items.findIndex(
			(item) => item.kind === "letter" && item.letter === "L"
		);
		expect(letterOffset(list, "L")).toBe(list.offsets[l]);
		expect(letterOffset(list, undefined)).toBe(0);
		expect(letterOffset(list, "Q")).toBe(0);
	});
});
