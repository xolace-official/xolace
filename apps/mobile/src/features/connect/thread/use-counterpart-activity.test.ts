import { describe, expect, it } from "vitest";
import { mountHook } from "@/lib/test/mount-hook";
import {
	sameActivity,
	useCounterpartActivity,
} from "./use-counterpart-activity";

describe("useCounterpartActivity", () => {
	it("idles without a channel", () => {
		let read: unknown;
		mountHook(() => {
			read = useCounterpartActivity(null, "xolacer_1");
		});
		expect(read).toEqual({ presence: null, typing: false });
	});
});

describe("sameActivity", () => {
	const here = { presence: { online: true }, typing: false };

	it("changes when typing starts or stops", () => {
		expect(sameActivity(here, { ...here, typing: true })).toBe(false);
	});
});
