import { describe, expect, it } from "vitest";
import { afterDryTap, ranDry, seekWithin } from "./offline-playback";

describe("ranDry: pause when the buffer runs out offline (#1009)", () => {
	it("pauses a track that stalls offline while playing", () => {
		expect(ranDry({ buffering: true, offline: true, wantsToPlay: true })).toBe(
			true
		);
	});
});

describe("afterDryTap: resume only on a tap, once back", () => {
	it("gets a fresh link and resumes once back", () => {
		expect(afterDryTap({ dry: true, offline: false })).toBe("fresh");
	});
});

describe("seekWithin: no seeking past what's loaded offline", () => {
	it("is a no-op past it offline", () => {
		expect(seekWithin({ offline: true, reached: 40, to: 41 })).toBeNull();
	});
});
