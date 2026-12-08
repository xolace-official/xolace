import { describe, expect, it } from "vitest";
import {
	CLOCK_MAX_ROUND_TRIP_MS,
	clockRetryIn,
	serverOffset,
	tapTime,
} from "./server-clock";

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

	it("finds a phone running fast as a negative offset", () => {
		expect(
			serverOffset({ receivedAt: 1100, sentAt: 1000, serverNow: -28_950 })
		).toBe(-30_000);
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

describe("clockRetryIn: asking again after a trip that couldn't tell", () => {
	it("waits 5 s, then twice as long each time, up to a minute", () => {
		expect([0, 1, 2, 3, 4, 5, 2000].map(clockRetryIn)).toEqual([
			5000, 10_000, 20_000, 40_000, 60_000, 60_000, 60_000,
		]);
	});
});

describe("tapTime (#1009)", () => {
	it("puts the tap on the server's clock", () => {
		expect(tapTime(1000, 120_000)).toBe(121_000);
	});

	it("sends none while the offset isn't known, so the tap is never stale", () => {
		expect(tapTime(1000, null)).toBeUndefined();
	});
});
