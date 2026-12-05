import { describe, expect, it } from "vitest";

import {
	formatCredits,
	formatDay,
	formatMonth,
	formatPieceLength,
	formatPlayTime,
	formatSignedCredits,
	formatTalkMinutes,
	formatUsd,
	talkMinutesOf,
} from "./format";

describe("talkMinutesOf", () => {
	it("names whole talk minutes, rounded down, as the app does", () => {
		expect(talkMinutesOf(0)).toBe("no talk minutes");
		expect(talkMinutesOf(59)).toBe("under a talk minute");
		expect(talkMinutesOf(60)).toBe("1 talk minute");
		expect(talkMinutesOf(119)).toBe("1 talk minute");
		expect(talkMinutesOf(1800)).toBe("30 talk minutes");
		expect(talkMinutesOf(360_000)).toBe("6,000 talk minutes");
	});

	it("counts a negative amount by its size", () => {
		expect(talkMinutesOf(-240)).toBe("4 talk minutes");
	});
});

describe("formatCredits", () => {
	it("puts the talk minutes beside the credits", () => {
		expect(formatCredits(1200)).toBe("1,200 credits · 20 talk minutes");
		expect(formatCredits(1)).toBe("1 credit · under a talk minute");
	});
});

describe("formatSignedCredits", () => {
	it("signs a movement and keeps its minutes", () => {
		expect(formatSignedCredits(600)).toBe("+600 · 10 talk minutes");
		expect(formatSignedCredits(-240)).toBe("−240 · 4 talk minutes");
		expect(formatSignedCredits(0)).toBe("0 · no talk minutes");
	});
});

describe("usage", () => {
	it("shows talk minutes to one decimal", () => {
		expect(formatTalkMinutes(1.5)).toBe("1.5");
		expect(formatTalkMinutes(12_345.678)).toBe("12,345.7");
		expect(formatTalkMinutes(0)).toBe("0");
	});

	it("shows dollars to the cent", () => {
		expect(formatUsd(1.05)).toBe("$1.05");
		expect(formatUsd(1234.5)).toBe("$1,234.50");
	});

	it("names a UTC month", () => {
		expect(formatMonth("2026-10")).toBe("Oct 2026");
		expect(formatMonth("2027-01")).toBe("Jan 2027");
	});

	it("names a calendar day as written", () => {
		expect(formatDay("2026-11-01")).toBe("1 Nov 2026");
		expect(formatDay("2027-01-31")).toBe("31 Jan 2027");
	});
});

describe("formatPieceLength", () => {
	it("names a piece's chosen length in seconds under a minute, else minutes", () => {
		expect(formatPieceLength(30)).toBe("30 s");
		expect(formatPieceLength(60)).toBe("1 min");
		expect(formatPieceLength(180)).toBe("3 min");
	});
});

describe("formatPlayTime", () => {
	it("shows how long a piece came back, to the second", () => {
		expect(formatPlayTime(59_600)).toBe("1:00");
		expect(formatPlayTime(58_400)).toBe("0:58");
		expect(formatPlayTime(180_000)).toBe("3:00");
	});
});
