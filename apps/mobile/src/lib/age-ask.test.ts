import { ConvexError } from "convex/values";
import { describe, expect, it, vi } from "vitest";
import { isAgeRefusal, onceInFront } from "./age-ask";

it("knows an age refusal from the server", () => {
	expect(isAgeRefusal(new ConvexError({ code: "age_required" }))).toBe(true);
	expect(
		isAgeRefusal(new ConvexError({ code: "age_restricted", status: "13_17" }))
	).toBe(true);
	expect(isAgeRefusal(new ConvexError({ code: "rate_limited" }))).toBe(false);
	expect(isAgeRefusal(new Error("offline"))).toBe(false);
});

function screen(focused: boolean) {
	const listeners = new Set<() => void>();
	return {
		addListener: (_: "focus", then: () => void) => {
			listeners.add(then);
			return () => listeners.delete(then);
		},
		focus: () => {
			for (const then of [...listeners]) {
				then();
			}
		},
		isFocused: () => focused,
	};
}

describe("onceInFront", () => {
	it("runs at once on the screen in front", () => {
		const close = vi.fn();
		onceInFront(screen(true), close);
		expect(close).toHaveBeenCalledOnce();
	});

	it("waits under a screen that opened over it, then runs once", () => {
		const sheet = screen(false);
		const close = vi.fn();
		onceInFront(sheet, close);
		expect(close).not.toHaveBeenCalled();
		sheet.focus();
		sheet.focus();
		expect(close).toHaveBeenCalledOnce();
	});
});
