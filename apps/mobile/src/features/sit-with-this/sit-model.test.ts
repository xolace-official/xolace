import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { canSwap, isSwapRefused, sitSource } from "./sit-model";

describe("the screen around the beats", () => {
	it("offers “Something different” only within a reflection, twice at most", () => {
		const base = {
			from: "reflect",
			kind: "text",
			linkOn: true,
			sheetOpen: false,
			stage: "play",
			swaps: 0,
		} as const;
		expect(canSwap(base)).toBe(true);
		expect(canSwap({ ...base, linkOn: false })).toBe(false);
		expect(canSwap({ ...base, linkOn: false, stage: "pre" })).toBe(true);
		expect(canSwap({ ...base, from: "kindling" })).toBe(false);
		expect(canSwap({ ...base, from: "today" })).toBe(false);
		expect(canSwap({ ...base, swaps: 2 })).toBe(false);
		expect(canSwap({ ...base, kind: "prompt" })).toBe(false);
		expect(canSwap({ ...base, sheetOpen: true })).toBe(false);
		expect(canSwap({ ...base, stage: "close" })).toBe(false);
	});
});

describe("where Sit reads its exercise", () => {
	const ids = { path: "path-session", route: "twig-session" };

	it("reads a reflection's path session", () => {
		expect(sitSource("reflect", ids)).toEqual({
			sessionId: "path-session",
			standalone: null,
		});
	});

	it("plays a kit item's exercise by its title, Three breaths without one", () => {
		expect(sitSource("kit", ids, "Box breathing")).toEqual({
			sessionId: null,
			standalone: "Box breathing",
		});
		expect(sitSource("kit", ids)).toEqual({
			sessionId: null,
			standalone: "reset",
		});
		expect(sitSource("today", ids, "Box breathing").standalone).toBe("reset");
	});
});

const PRODUCTION_MESSAGE =
	"[CONVEX M(exercises:recordSwap)] [Request ID: abc123] Server Error";

describe("a swap the server refuses", () => {
	it("reads the code when production scrubs the message", () => {
		const limit = new ConvexError({ code: "swap_limit_reached" });
		limit.message = PRODUCTION_MESSAGE;
		const notAllowed = new ConvexError({ code: "swap_not_allowed" });
		notAllowed.message = PRODUCTION_MESSAGE;
		expect(isSwapRefused(limit)).toBe(true);
		expect(isSwapRefused(notAllowed)).toBe(true);
	});

	it("still reads a server from before the codes", () => {
		expect(
			isSwapRefused(new Error("Uncaught Error: Maximum swaps reached"))
		).toBe(true);
		expect(
			isSwapRefused(new Error("Exercise not allowed for this session"))
		).toBe(true);
	});
});
