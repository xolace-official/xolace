import { describe, expect, it } from "vitest";
import { CLOCK_MAX_ROUND_TRIP_MS, serverOffset, tapTime } from "./server-clock";

describe("serverOffset: the phone's clock against Xolace's (#1009)", () => {
	it("finds a phone running two minutes slow, from the middle of the trip", () => {
		const sentAt = 1_000_000;
		expect(
			serverOffset({
				receivedAt: sentAt + 200,
				sentAt,
				serverNow: sentAt + 120_100,
			})
		).toBe(120_000);
	});

	it("can't tell from a trip too slow, such as a call queued offline", () => {
		expect(
			serverOffset({
				receivedAt: CLOCK_MAX_ROUND_TRIP_MS + 1,
				sentAt: 0,
				serverNow: 0,
			})
		).toBeNull();
	});
});

describe("tapTime (#1009)", () => {
	it("sends none while the offset isn't known, so the tap is never stale", () => {
		expect(tapTime(1000, null)).toBeUndefined();
	});
});
