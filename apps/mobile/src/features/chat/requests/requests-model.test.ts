import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { REQUESTS } from "../dev/fixtures";
import { dateAndTime } from "../times";
import { requestsWaiting, spokenRequest, whyNot } from "./requests-model";

const [SOON, LATER] = REQUESTS;
const MINUTE = 60_000;

const leftWith = (ms: number) =>
	requestsWaiting([{ ...LATER, requestExpiresAt: ms }], 0)[0]?.left.text;

describe("the requests waiting", () => {
	it("says who, where they came from and whether they've talked", () => {
		const now = SOON.requestExpiresAt - 30 * MINUTE;
		expect(requestsWaiting([...REQUESTS], now)).toMatchObject([
			{
				again: false,
				from: "Just after a session",
				left: { text: "Expires in 30 min" },
				name: "Camper 7KQ2",
			},
			{ again: true, from: "From your profile", name: "Camper M3XD" },
		]);
	});

	it("keeps one this phone's clock says has lapsed, for as long as the server has it", () => {
		const fast = LATER.requestExpiresAt + 5 * 60 * MINUTE;
		expect(requestsWaiting([...REQUESTS], fast)).toMatchObject([
			{ id: "first", left: { text: "Expires in less than a minute" } },
			{ id: "second", left: { text: "Expires in less than a minute" } },
		]);
	});

	it.each([
		{ ms: 47.9 * 60 * MINUTE, text: "Expires in 47 h" },
		{ ms: 60 * MINUTE, text: "Expires in 1 h" },
		{ ms: 60 * MINUTE - 1, text: "Expires in 59 min" },
		{ ms: MINUTE, text: "Expires in 1 min" },
		{ ms: MINUTE - 1, text: "Expires in less than a minute" },
	])("counts down: $text", ({ ms, text }) => {
		expect(leftWith(ms)).toBe(text);
	});

	it("is read out whole, with the units in words", () => {
		const [first] = requestsWaiting([{ ...SOON, requestExpiresAt: MINUTE }], 0);
		expect(first && spokenRequest(first)).toBe(
			"Camper 7KQ2. New request. Just after a session. Expires in 1 minute"
		);
	});
});

it("says why an answer wasn't taken", () => {
	const no = (code: string, more = {}) =>
		whyNot(new ConvexError({ code, ...more }));
	expect(no("xolacer_full", { max: 8 })).toContain("You have 8 chats open");
	expect(no("seeker_limit")).toContain("They have as many chats open");
	expect(no("age_restricted")).toContain("18 and over");
	expect(whyNot(new Error("Lost"))).toBe(
		"Check your connection and try again."
	);
	const until = new Date(2027, 0, 5, 14, 20).getTime();
	expect(no("restricted", { until })).toBe(
		`You can't send messages until ${dateAndTime(until)}.`
	);
	expect(no("banned")).toBe("Chat is no longer available on your account.");
});
