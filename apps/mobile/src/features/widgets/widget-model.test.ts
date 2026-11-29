import { describe, expect, it } from "vitest";
import {
	neutralPayload,
	WIDGET_PALETTE_KEYS,
	WIDGET_PAYLOAD_KEYS,
	type WidgetPayload,
} from "@/lib/widgets/payload";
import { WIDGET_COPY as C } from "./copy";
import {
	nextLocalMidnight,
	type WidgetSnapshot,
	widgetTimeline,
} from "./widget-model";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
/** Monday 5 January 2026, noon UTC. */
const NOON_UTC = Date.UTC(2026, 0, 5, 12);
const VENT = "xolace://voice-vent?from=widget";

const snapshot = (
	streak: Partial<WidgetSnapshot["streak"]> = {},
	followUp: WidgetSnapshot["followUp"] = null
): WidgetSnapshot => ({
	followUp,
	streak: {
		current: 0,
		daysShowedUp: 0,
		showedUpToday: false,
		timezone: "UTC",
		...streak,
	},
});

const nowEntry = (s: WidgetSnapshot, now = NOON_UTC) =>
	widgetTimeline(s, now)[0].payload;

describe("the streak headline", () => {
	it("is the streak while one is lit", () => {
		const payload = nowEntry(snapshot({ current: 6, daysShowedUp: 20 }));
		expect(payload.headline).toBe("Day 6");
		expect(payload.headlineShort).toBe("Day 6");
	});

	it("falls back to days showed up when the streak is 0", () => {
		expect(nowEntry(snapshot({ daysShowedUp: 12 })).headline).toBe(
			"12 days showed up"
		);
		expect(nowEntry(snapshot({ daysShowedUp: 12 })).headlineShort).toBe(
			"12 days"
		);
		expect(nowEntry(snapshot({ daysShowedUp: 1 })).headline).toBe(
			"1 day showed up"
		);
	});

	it("welcomes someone who hasn't showed up yet", () => {
		const payload = nowEntry(snapshot());
		expect(payload.headline).toBe(C.firstDay.headline);
		expect(payload.headlineShort).toBe(C.firstDay.short);
	});

	it("says whether today already counts", () => {
		expect(nowEntry(snapshot({ current: 2, showedUpToday: true })).detail).toBe(
			C.detail.showedUp
		);
		expect(nowEntry(snapshot({ current: 2 })).detail).toBe(C.detail.open);
	});
});

describe("the quick action", () => {
	it("is Vent, opening the vent from the widget, as is a tap anywhere", () => {
		for (const s of [
			snapshot({ current: 3 }),
			snapshot({ daysShowedUp: 4 }),
			snapshot(),
		]) {
			const payload = nowEntry(s);
			expect(payload.actionLabel).toBe(C.vent);
			expect(payload.actionUrl).toBe(VENT);
			expect(payload.url).toBe(VENT);
		}
	});
});

type FollowUp = NonNullable<WidgetSnapshot["followUp"]>;
const CARD_ID = "k57abc123def" as FollowUp["cardId"];
const CHECK_IN = "xolace://check-in?cardId=k57abc123def&from=widget";
const WORDS = "Your last session sounded heavy. How's it sitting now?";

const waiting = (fields: Partial<FollowUp> = {}): FollowUp => ({
	cardId: CARD_ID,
	waitingFrom: NOON_UTC - HOUR,
	...fields,
});

describe("a waiting follow-up (#953)", () => {
	it("takes priority over the streak fact, in the card's own words", () => {
		const payload = nowEntry(
			snapshot({ current: 6 }, waiting({ cardText: WORDS }))
		);
		expect(payload.kind).toBe("follow-up");
		expect(payload.headline).toBe(WORDS);
		// Too long for a small widget to hold whole: it says a check-in waits.
		expect(payload.headlineShort).toBe("A check-in is waiting");
	});

	it("says only that a check-in is waiting when the server sent no words", () => {
		const payload = nowEntry(snapshot({ current: 6 }, waiting()));
		expect(payload.kind).toBe("follow-up");
		expect(payload.headline).toBe("A check-in is waiting");
		expect(payload.headlineShort).toBe("A check-in is waiting");
	});

	it("offers Check in, opening that card from the widget, as does a tap anywhere", () => {
		for (const followUp of [waiting(), waiting({ cardText: WORDS })]) {
			const payload = nowEntry(snapshot({}, followUp));
			expect(payload.actionLabel).toBe("Check in");
			expect(payload.actionUrl).toBe(CHECK_IN);
			expect(payload.url).toBe(CHECK_IN);
		}
	});

	it("waits until the app would show the card", () => {
		const entries = widgetTimeline(
			snapshot({ current: 2 }, waiting({ waitingFrom: NOON_UTC + 3 * HOUR })),
			NOON_UTC
		);
		expect(entries.map((e) => e.date.getTime())).toEqual([
			NOON_UTC,
			NOON_UTC + 3 * HOUR,
			Date.UTC(2026, 0, 6),
		]);
		expect(entries.map((e) => e.payload.kind)).toEqual([
			"fact",
			"follow-up",
			"follow-up",
		]);
		expect(entries[0].payload.actionUrl).toBe(VENT);
	});

	it("shows at once when its wait began after the app got the snapshot", () => {
		const entries = widgetTimeline(
			snapshot({}, waiting({ waitingFrom: NOON_UTC + 30 * MINUTE })),
			NOON_UTC + HOUR,
			NOON_UTC
		);
		expect(entries[0].date.getTime()).toBe(NOON_UTC + HOUR);
		expect(entries[0].payload.kind).toBe("follow-up");
	});

	it("still leads after midnight", () => {
		const entries = widgetTimeline(
			snapshot({ current: 4, showedUpToday: true }, waiting()),
			NOON_UTC
		);
		expect(entries.map((e) => e.payload.headline)).toEqual([
			"A check-in is waiting",
			"A check-in is waiting",
		]);
	});

	it("gone from the snapshot (answered or dismissed), the streak fact is back", () => {
		const payload = nowEntry(snapshot({ current: 6 }, null));
		expect(payload.kind).toBe("fact");
		expect(payload.headline).toBe("Day 6");
		expect(payload.actionUrl).toBe(VENT);
	});
});

describe("the timeline", () => {
	it("starts now and flips 'showed up today' at the next local midnight", () => {
		const entries = widgetTimeline(
			snapshot({ current: 4, showedUpToday: true }),
			NOON_UTC
		);
		expect(entries.map((e) => e.date.getTime())).toEqual([
			NOON_UTC,
			Date.UTC(2026, 0, 6),
		]);
		expect(entries[0].payload.detail).toBe(C.detail.showedUp);
		expect(entries[1].payload.detail).toBe(C.detail.open);
		expect(entries[1].payload.headline).toBe("Day 4");
	});

	it("lets a streak today didn't keep lapse at midnight", () => {
		const entries = widgetTimeline(
			snapshot({ current: 4, daysShowedUp: 9, showedUpToday: false }),
			NOON_UTC
		);
		expect(entries[0].payload.headline).toBe("Day 4");
		expect(entries[1].payload.headline).toBe(C.daysShowedUp(9));
	});

	it("uses the user's midnight, not UTC's", () => {
		const entries = widgetTimeline(
			snapshot({ current: 1, showedUpToday: true, timezone: "Asia/Tokyo" }),
			NOON_UTC
		);
		// Noon UTC is 21:00 in Tokyo; Tokyo's midnight is 15:00 UTC.
		expect(entries[1].date.getTime()).toBe(Date.UTC(2026, 0, 5, 15));
	});

	it("drops what a snapshot from before midnight said about today", () => {
		// The app got the snapshot at noon and writes it again the next morning.
		const nextMorning = Date.UTC(2026, 0, 6, 8);
		const entries = widgetTimeline(
			snapshot({ current: 4, showedUpToday: true }),
			nextMorning,
			NOON_UTC
		);
		expect(entries.map((e) => e.date.getTime())).toEqual([nextMorning]);
		expect(entries[0].payload.detail).toBe(C.detail.open);
	});

	it("covers no more than the next 24 hours", () => {
		for (const timezone of ["UTC", "Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
			for (const entry of widgetTimeline(snapshot({ timezone }), NOON_UTC)) {
				expect(entry.date.getTime() - NOON_UTC).toBeGreaterThanOrEqual(0);
				expect(entry.date.getTime() - NOON_UTC).toBeLessThanOrEqual(24 * HOUR);
			}
		}
	});
});

describe("nextLocalMidnight", () => {
	const NY = "America/New_York";

	it("lands on midnight across the spring-forward day", () => {
		// 12:00 EDT on Sunday 8 March 2026, the day clocks went forward.
		expect(nextLocalMidnight(Date.UTC(2026, 2, 8, 16), NY)).toBe(
			Date.UTC(2026, 2, 9, 4)
		);
		// 12:00 EST on Saturday 7 March: the next midnight is still EST.
		expect(nextLocalMidnight(Date.UTC(2026, 2, 7, 17), NY)).toBe(
			Date.UTC(2026, 2, 8, 5)
		);
	});

	it("lands on midnight across the fall-back day", () => {
		// 12:00 EDT on Saturday 31 October: midnight is still EDT.
		expect(nextLocalMidnight(Date.UTC(2026, 9, 31, 16), NY)).toBe(
			Date.UTC(2026, 10, 1, 4)
		);
		// 12:00 EST on Sunday 1 November, the day clocks went back.
		expect(nextLocalMidnight(Date.UTC(2026, 10, 1, 17), NY)).toBe(
			Date.UTC(2026, 10, 2, 5)
		);
	});

	it("treats an unknown timezone as UTC", () => {
		expect(nextLocalMidnight(NOON_UTC, "Not/AZone")).toBe(Date.UTC(2026, 0, 6));
	});
});

describe("the neutral state", () => {
	it("says only 'Open Xolace' and opens the app from the widget", () => {
		const payload = neutralPayload();
		expect(payload.kind).toBe("neutral");
		expect(payload.headline).toBe("Open Xolace");
		expect(payload.detail).toBe("");
		expect(payload.url).toBe("xolace://?from=widget");
		expect(payload.actionUrl).toBe("xolace://?from=widget");
	});
});

describe("the payload allowlist", () => {
	const payloads: WidgetPayload[] = [
		neutralPayload(),
		...[
			snapshot(),
			snapshot({ current: 9, daysShowedUp: 30, showedUpToday: true }),
			snapshot({ daysShowedUp: 2, timezone: "Asia/Tokyo" }),
			snapshot({ current: 3 }, waiting()),
			snapshot({}, waiting({ cardText: WORDS, waitingFrom: NOON_UTC + HOUR })),
		].flatMap((s) => widgetTimeline(s, NOON_UTC).map((e) => e.payload)),
	];

	it("writes exactly the allowed keys, nothing from the snapshot", () => {
		for (const payload of payloads) {
			expect(Object.keys(payload).sort()).toEqual(
				[...WIDGET_PAYLOAD_KEYS].sort()
			);
		}
	});

	it("carries exactly the allowed palette, in both appearances", () => {
		for (const payload of payloads) {
			expect(Object.keys(payload.palette).sort()).toEqual(["dark", "light"]);
			for (const colors of [payload.palette.light, payload.palette.dark]) {
				expect(Object.keys(colors).sort()).toEqual(
					[...WIDGET_PALETTE_KEYS].sort()
				);
			}
		}
	});

	it("holds only display-ready text and colours", () => {
		for (const payload of payloads) {
			const { palette, ...text } = payload;
			for (const value of Object.values(text)) {
				expect(typeof value).toBe("string");
			}
			for (const value of [
				...Object.values(palette.light),
				...Object.values(palette.dark),
			]) {
				expect(value).toMatch(/^#[0-9a-f]{6}$/i);
			}
		}
	});
});
