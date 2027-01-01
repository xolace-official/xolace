import { CHAT_MESSAGE_MAX_CHARS } from "@xolace/backend/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { overBy } from "./length";

const FAMILY = "👨‍👩‍👧";

describe("how far over the limit a message is", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("is nothing up to the limit, and counts from there", () => {
		expect(overBy("a".repeat(CHAT_MESSAGE_MAX_CHARS))).toBe(0);
		expect(overBy("a".repeat(CHAT_MESSAGE_MAX_CHARS + 3))).toBe(3);
	});

	it("leaves out the spaces around it, which aren't sent", () => {
		expect(overBy(`  ${"a".repeat(CHAT_MESSAGE_MAX_CHARS)}\n\n`)).toBe(0);
	});

	it.each([
		["with", undefined],
		["without", { ...Intl, Segmenter: undefined }],
	])("counts an emoji as one %s Intl.Segmenter", (_, intl) => {
		if (intl) {
			const { Segmenter: __, ...rest } = intl;
			vi.stubGlobal("Intl", rest);
		}
		expect(overBy(FAMILY.repeat(CHAT_MESSAGE_MAX_CHARS))).toBe(0);
		expect(overBy(FAMILY.repeat(CHAT_MESSAGE_MAX_CHARS + 1))).toBe(1);
	});
});
