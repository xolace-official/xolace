import { describe, expect, it } from "vitest";
import { afterDryTap, ranDry, seekWithin } from "./offline-playback";

describe("ranDry: pause when the buffer runs out offline (#1009)", () => {
	it("pauses a track that stalls offline while playing", () => {
		expect(ranDry({ buffering: true, offline: true, wantsToPlay: true })).toBe(
			true
		);
	});

	it.each([
		["still has data", { buffering: false, offline: true, wantsToPlay: true }],
		["stalls online", { buffering: true, offline: false, wantsToPlay: true }],
		[
			"was paused by the listener",
			{ buffering: true, offline: true, wantsToPlay: false },
		],
	])("plays on when it %s", (_, at) => {
		expect(ranDry(at)).toBe(false);
	});
});

describe("afterDryTap: resume only on a tap, once back", () => {
	it("waits while still offline", () => {
		expect(afterDryTap({ dry: true, offline: true })).toBe("wait");
	});

	it("gets a fresh link and resumes once back", () => {
		expect(afterDryTap({ dry: true, offline: false })).toBe("fresh");
	});

	it("toggles as ever when it never ran dry", () => {
		expect(afterDryTap({ dry: false, offline: true })).toBe("toggle");
		expect(afterDryTap({ dry: false, offline: false })).toBe("toggle");
	});
});

describe("seekWithin: no seeking past what's loaded offline", () => {
	it("goes anywhere online", () => {
		expect(seekWithin({ offline: false, reached: 10, to: 90 })).toBe(90);
	});

	it("goes back within what has played offline", () => {
		expect(seekWithin({ offline: true, reached: 40, to: 12 })).toBe(12);
		expect(seekWithin({ offline: true, reached: 40, to: 40 })).toBe(40);
	});

	it("is a no-op past it offline", () => {
		expect(seekWithin({ offline: true, reached: 40, to: 41 })).toBeNull();
	});
});
