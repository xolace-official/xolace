import { describe, expect, it } from "vitest";
import {
	neutralPayload,
	PINNED_VIEW_KEYS,
	WIDGET_PALETTE_KEYS,
	WIDGET_PAYLOAD_KEYS,
	type WidgetPayload,
	welcomePayload,
} from "@/lib/widgets/payload";
import { WIDGET_WEEK_KEYS } from "@/lib/widgets/week-payload";
import { XOLACE_WIDGET_CONFIGURATION } from "@/lib/widgets/widget-configuration";
import { WIDGET_COPY as C } from "./copy";
import type { WidgetSnapshot } from "./widget-headline";
import { widgetTimeline } from "./widget-model";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
/** Monday 5 January 2026, noon UTC. */
const NOON_UTC = Date.UTC(2026, 0, 5, 12);
const VENT = "xolace://voice-vent?from=widget";

/**
 * The week ending 5 January 2026 (a Monday), with the given days showed up.
 * The server sends it for everyone; whether it draws is Plus's to say.
 */
const weekOf = (...showedUp: string[]): WidgetSnapshot["week"] =>
	[
		"2025-12-30",
		"2025-12-31",
		"2026-01-01",
		"2026-01-02",
		"2026-01-03",
		"2026-01-04",
		"2026-01-05",
	].map((dayKey) => ({ dayKey, showedUp: showedUp.includes(dayKey) }));

const snapshot = (
	streak: Partial<WidgetSnapshot["streak"]> = {},
	followUp: WidgetSnapshot["followUp"] = null,
	more: Partial<
		Pick<
			WidgetSnapshot,
			"achievement" | "letter" | "plus" | "quote" | "sparks" | "week"
		>
	> = {}
): WidgetSnapshot => ({
	achievement: null,
	followUp,
	letter: null,
	plus: false,
	quote: { curated: null, personal: null },
	sparks: { balance: 0, latestBadge: null },
	week: weekOf(),
	...more,
	streak: {
		current: 0,
		daysShowedUp: 0,
		freezeCoversToday: false,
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

	it("says when today already counts, and nothing before 18:00 when it doesn't", () => {
		expect(nowEntry(snapshot({ current: 2, showedUpToday: true })).detail).toBe(
			C.detail.showedUp
		);
		expect(nowEntry(snapshot({ current: 2 })).detail).toBe("");
		expect(nowEntry(snapshot({ daysShowedUp: 3 })).detail).toBe("");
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
	waitingUntil: NOON_UTC + 3 * 24 * HOUR,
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
			snapshot(
				{ current: 2, showedUpToday: true },
				waiting({ waitingFrom: NOON_UTC + 3 * HOUR })
			),
			NOON_UTC
		);
		expect(entries.map((e) => e.date.getTime())).toEqual([
			NOON_UTC,
			NOON_UTC + 3 * HOUR,
			Date.UTC(2026, 0, 6),
			Date.UTC(2026, 0, 6, 18),
			Date.UTC(2026, 0, 7),
			NOON_UTC + 3 * 24 * HOUR,
		]);
		expect(entries.map((e) => e.payload.kind)).toEqual([
			"fact",
			"follow-up",
			"follow-up",
			"follow-up",
			"follow-up",
			"fact",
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
		const beforeItsEnd = entries.filter(
			(e) => e.date.getTime() < NOON_UTC + 3 * 24 * HOUR
		);
		expect(beforeItsEnd.map((e) => e.payload.headline)).toEqual([
			"A check-in is waiting",
			"A check-in is waiting",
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
		expect(entries.map((e) => e.date.getTime()).slice(0, 2)).toEqual([
			NOON_UTC,
			Date.UTC(2026, 0, 6),
		]);
		expect(entries[0].payload.detail).toBe(C.detail.showedUp);
		expect(entries[1].payload.detail).toBe("");
		expect(entries[1].payload.headline).toBe("Day 4");
	});

	it("lets a streak today didn't keep lapse at midnight", () => {
		const entries = widgetTimeline(
			snapshot({ current: 4, daysShowedUp: 9, showedUpToday: false }),
			NOON_UTC
		);
		expect(entries[0].payload.headline).toBe("Day 4");
		expect(entries.at(-1)?.payload.headline).toBe(C.daysShowedUp(9));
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
		expect(entries[0].date.getTime()).toBe(nextMorning);
		expect(entries[0].payload.detail).toBe("");
		expect(entries[0].payload.headline).toBe("Day 4");
	});

	it("ends at the second midnight, where no write since means tomorrow didn't count", () => {
		// Kept today, at noon: the last entry is no streak still going on Wednesday.
		const entries = widgetTimeline(
			snapshot({ current: 4, daysShowedUp: 9, showedUpToday: true }),
			NOON_UTC
		);
		expect(entries.map((e) => e.date.getTime())).toEqual([
			NOON_UTC,
			Date.UTC(2026, 0, 6),
			Date.UTC(2026, 0, 6, 18),
			Date.UTC(2026, 0, 7),
		]);
		expect(entries.map((e) => e.payload.kind)).toEqual([
			"fact",
			"fact",
			"streak-at-risk",
			"fact",
		]);
		expect(entries.at(-1)?.payload.headline).toBe(C.daysShowedUp(9));
	});

	it("goes no further than the second midnight without a follow-up", () => {
		for (const timezone of ["UTC", "Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
			for (const entry of widgetTimeline(snapshot({ timezone }), NOON_UTC)) {
				expect(entry.date.getTime() - NOON_UTC).toBeGreaterThanOrEqual(0);
				expect(entry.date.getTime() - NOON_UTC).toBeLessThanOrEqual(48 * HOUR);
			}
		}
	});
});

type Letter = NonNullable<WidgetSnapshot["letter"]>;
type Achievement = NonNullable<WidgetSnapshot["achievement"]>;
const LETTER: Letter = { letterId: "j97letter1" as Letter["letterId"] };
const READ_IT = "xolace://letters/read/j97letter1?from=widget";
const BADGE: Achievement = {
	achievementId: "streak-10",
	art: { fallback: false, thumbhash: null, url: "https://example.test/b.webp" },
	id: "n17badge1" as Achievement["id"],
	title: "10-day streak",
};
/**
 * The badges list, where the unlock moment plays the unseen badge and marks
 * it seen; its detail sheet would leave it unseen, so the widget kept it.
 */
const SEE_IT = "xolace://achievements?from=widget";
const SIT = "xolace://sit-with-this?from=widget";
/** 19:00 UTC on Monday 5 January: past 18:00 for a UTC user. */
const EVENING_UTC = Date.UTC(2026, 0, 5, 19);
const at = (hour: number) => Date.UTC(2026, 0, 5, hour);

describe("an unopened letter (#954)", () => {
	it("leads over the streak, saying only that a letter came", () => {
		const payload = nowEntry(
			snapshot({ current: 6, showedUpToday: true }, null, { letter: LETTER })
		);
		expect(payload.kind).toBe("letter");
		expect(payload.headline).toBe(C.letter.headline);
		expect(payload.headlineShort).toBe(C.letter.short);
	});

	it("offers Read it, opening that letter from the widget, as does a tap anywhere", () => {
		const payload = nowEntry(snapshot({}, null, { letter: LETTER }));
		expect(payload.actionLabel).toBe("Read it");
		expect(payload.actionUrl).toBe(READ_IT);
		expect(payload.url).toBe(READ_IT);
	});

	it("comes after a waiting follow-up", () => {
		const payload = nowEntry(snapshot({}, waiting(), { letter: LETTER }));
		expect(payload.kind).toBe("follow-up");
	});
});

describe("a streak not kept yet today, after 18:00 (#954)", () => {
	it("speaks up at 18:00 local with a one-minute sit", () => {
		const entries = widgetTimeline(snapshot({ current: 4 }), NOON_UTC);
		expect(entries.map((e) => e.date.getTime())).toEqual([
			NOON_UTC,
			at(18),
			Date.UTC(2026, 0, 6),
			Date.UTC(2026, 0, 7),
		]);
		const evening = entries[1].payload;
		expect(evening.kind).toBe("streak-at-risk");
		expect(evening.headline).toBe(C.streakAtRisk.headline);
		expect(evening.headlineShort).toBe(C.streakAtRisk.short);
		expect(evening.detail).toBe(C.streakAtRisk.detail(4));
		expect(evening.actionLabel).toBe("Sit for a minute");
		expect(evening.actionUrl).toBe(SIT);
		expect(evening.url).toBe(SIT);
	});

	it("is what shows when the app writes after 18:00", () => {
		expect(nowEntry(snapshot({ current: 4 }), EVENING_UTC).kind).toBe(
			"streak-at-risk"
		);
	});

	it("never comes once today counts", () => {
		const entries = widgetTimeline(
			snapshot({ current: 4, showedUpToday: true }),
			NOON_UTC
		);
		expect(entries.map((e) => e.date.getTime())).not.toContain(at(18));
		expect(
			nowEntry(snapshot({ current: 4, showedUpToday: true }), EVENING_UTC).kind
		).toBe("fact");
	});

	it("never comes without a streak going", () => {
		const entries = widgetTimeline(snapshot({ daysShowedUp: 9 }), NOON_UTC);
		expect(entries.map((e) => e.payload.kind)).not.toContain("streak-at-risk");
		expect(nowEntry(snapshot({ daysShowedUp: 9 }), EVENING_UTC).kind).toBe(
			"fact"
		);
	});

	it("comes tomorrow evening for a streak today kept, then closes that day", () => {
		const entries = widgetTimeline(
			snapshot({ current: 4, daysShowedUp: 9, showedUpToday: true }),
			EVENING_UTC
		);
		expect(entries.map((e) => e.date.getTime())).toEqual([
			EVENING_UTC,
			Date.UTC(2026, 0, 6),
			Date.UTC(2026, 0, 6, 18),
			// Past the 24 hours, so the last entry never speaks for a day that's over.
			Date.UTC(2026, 0, 7),
		]);
		expect(entries.map((e) => e.payload.kind)).toEqual([
			"fact",
			"fact",
			"streak-at-risk",
			"fact",
		]);
		// No write since: tomorrow didn't count, so the streak has lapsed.
		expect(entries[3].payload.headline).toBe(C.daysShowedUp(9));
	});

	it("uses the user's 18:00, not UTC's", () => {
		const entries = widgetTimeline(
			snapshot({ current: 2, timezone: "America/New_York" }),
			NOON_UTC
		);
		// 18:00 EST is 23:00 UTC; midnight EST is 05:00 UTC.
		expect(entries.map((e) => e.date.getTime())).toEqual([
			NOON_UTC,
			at(23),
			Date.UTC(2026, 0, 6, 5),
			Date.UTC(2026, 0, 7, 5),
		]);
		expect(entries[1].payload.kind).toBe("streak-at-risk");
	});

	it("comes after a letter, and before a new badge", () => {
		expect(
			nowEntry(snapshot({ current: 4 }, null, { letter: LETTER }), EVENING_UTC)
				.kind
		).toBe("letter");
		expect(
			nowEntry(
				snapshot({ current: 4 }, null, { achievement: BADGE }),
				EVENING_UTC
			).kind
		).toBe("streak-at-risk");
	});
});

describe("a new achievement (#954)", () => {
	it("names the badge over the streak fact, with See it opening the badges, where the unlock moment plays it", () => {
		const payload = nowEntry(
			snapshot({ current: 6, showedUpToday: true }, null, {
				achievement: BADGE,
			})
		);
		expect(payload.kind).toBe("achievement");
		expect(payload.headline).toBe("10-day streak");
		expect(payload.headlineShort).toBe(C.achievement.short);
		expect(payload.actionLabel).toBe("See it");
		expect(payload.actionUrl).toBe(SEE_IT);
		expect(payload.url).toBe(SEE_IT);
	});

	it("comes after a letter", () => {
		expect(
			nowEntry(snapshot({}, null, { achievement: BADGE, letter: LETTER })).kind
		).toBe("letter");
	});
});

describe("the priority order (#950)", () => {
	it("follow-up, letter, streak at risk, new badge, then the fact", () => {
		const everything = { achievement: BADGE, letter: LETTER };
		const kinds = [
			snapshot({ current: 4 }, waiting(), everything),
			snapshot({ current: 4 }, null, everything),
			snapshot({ current: 4 }, null, { achievement: BADGE }),
			snapshot({ current: 4, showedUpToday: true }, null, {
				achievement: BADGE,
			}),
			snapshot({ current: 4, showedUpToday: true }),
		].map((s) => nowEntry(s, EVENING_UTC).kind);
		expect(kinds).toEqual([
			"follow-up",
			"letter",
			"streak-at-risk",
			"achievement",
			"fact",
		]);
	});

	it("every headline has its quick action, a from=widget link, and a tap goes there too", () => {
		const everyKind = [
			snapshot({ current: 4 }, waiting()),
			snapshot({}, null, { letter: LETTER }),
			snapshot({ current: 4 }),
			snapshot({}, null, { achievement: BADGE }),
			snapshot({ daysShowedUp: 2 }),
		].map((s) => nowEntry(s, EVENING_UTC));
		expect(everyKind.map((p) => [p.kind, p.actionLabel, p.actionUrl])).toEqual([
			["follow-up", "Check in", CHECK_IN],
			["letter", "Read it", READ_IT],
			["streak-at-risk", "Sit for a minute", SIT],
			["achievement", "See it", SEE_IT],
			["fact", "Vent", VENT],
		]);
		for (const payload of everyKind) {
			expect(payload.actionUrl).toMatch(/[?&]from=widget$/);
			expect(payload.url).toBe(payload.actionUrl);
		}
	});
});

describe("a freeze covering today (#954)", () => {
	it("keeps the streak past midnight, never dropping to days showed up", () => {
		const entries = widgetTimeline(
			snapshot({ current: 4, daysShowedUp: 9, freezeCoversToday: true }),
			NOON_UTC
		);
		const afterMidnight = entries.find(
			(e) => e.date.getTime() === Date.UTC(2026, 0, 6)
		);
		expect(afterMidnight?.payload.headline).toBe("Day 4");
	});
});

describe("a follow-up that stops waiting (#954)", () => {
	it("leaves the widget when its wait ends, and the streak is back", () => {
		const entries = widgetTimeline(
			snapshot(
				{ current: 4, showedUpToday: true },
				waiting({ waitingUntil: NOON_UTC + 2 * HOUR })
			),
			NOON_UTC
		);
		expect(entries.map((e) => e.date.getTime())).toEqual([
			NOON_UTC,
			NOON_UTC + 2 * HOUR,
			Date.UTC(2026, 0, 6),
			Date.UTC(2026, 0, 6, 18),
			Date.UTC(2026, 0, 7),
		]);
		expect(entries.map((e) => e.payload.kind)).toEqual([
			"follow-up",
			"fact",
			"fact",
			"streak-at-risk",
			"fact",
		]);
	});

	it("shows the card gone when the app writes an old snapshot after its wait", () => {
		// Got at noon on Monday, written again on Friday with no new result.
		const friday = Date.UTC(2026, 0, 9, 9);
		const entries = widgetTimeline(
			snapshot({ current: 4, daysShowedUp: 9 }, waiting()),
			friday,
			NOON_UTC
		);
		expect(entries).toHaveLength(1);
		expect(entries[0].payload.kind).toBe("fact");
		expect(entries[0].payload.headline).toBe(C.daysShowedUp(9));
	});

	it("ends a wait days away, so a card never outlives it on the widget", () => {
		// A ready card with three days left, and the app never opened again.
		const entries = widgetTimeline(
			snapshot({ current: 4 }, waiting()),
			NOON_UTC
		);
		const end = entries.find(
			(e) => e.date.getTime() === NOON_UTC + 3 * 24 * HOUR
		);
		expect(end?.payload.kind).toBe("fact");
		expect(entries.at(-1)?.payload.kind).toBe("fact");
	});

	it("never shows one whose wait ended before the write", () => {
		const payload = nowEntry(
			snapshot({}, waiting({ waitingUntil: NOON_UTC - HOUR }))
		);
		expect(payload.kind).toBe("fact");
	});
});

describe("across a DST change (#954)", () => {
	const NY = "America/New_York";

	it("flips at local midnight and 18:00 on the spring-forward day", () => {
		// 12:00 EDT on Sunday 8 March 2026, the day clocks went forward.
		const noonEdt = Date.UTC(2026, 2, 8, 16);
		const entries = widgetTimeline(
			snapshot({ current: 3, daysShowedUp: 5, timezone: NY }),
			noonEdt
		);
		expect(entries.map((e) => e.date.getTime())).toEqual([
			noonEdt,
			Date.UTC(2026, 2, 8, 22),
			Date.UTC(2026, 2, 9, 4),
			Date.UTC(2026, 2, 10, 4),
		]);
		expect(entries.map((e) => e.payload.kind)).toEqual([
			"fact",
			"streak-at-risk",
			"fact",
			"fact",
		]);
		expect(entries[2].payload.headline).toBe(C.daysShowedUp(5));
	});

	it("reaches the midnight that ends a 25-hour day", () => {
		// 00:15 EDT on Sunday 1 November: that day's midnight is 24 h 45 min off.
		const earlyEdt = Date.UTC(2026, 10, 1, 4, 15);
		const entries = widgetTimeline(
			snapshot({ current: 3, daysShowedUp: 5, timezone: NY }),
			earlyEdt
		);
		expect(entries.map((e) => e.date.getTime())).toContain(
			Date.UTC(2026, 10, 2, 5)
		);
		expect(entries.at(-1)?.payload.kind).toBe("fact");
		expect(entries.at(-1)?.payload.headline).toBe(C.daysShowedUp(5));
	});

	it("flips at local midnight on the fall-back day", () => {
		// 23:30 EDT on Saturday 31 October; clocks go back at 02:00 Sunday.
		const lateEdt = Date.UTC(2026, 10, 1, 3, 30);
		const entries = widgetTimeline(
			snapshot({ current: 3, showedUpToday: true, timezone: NY }),
			lateEdt
		);
		// Midnight is still EDT (04:00 UTC); Sunday's 18:00 and the midnight
		// closing it are EST (23:00 and 05:00 UTC).
		expect(entries.map((e) => e.date.getTime())).toEqual([
			lateEdt,
			Date.UTC(2026, 10, 1, 4),
			Date.UTC(2026, 10, 1, 23),
			Date.UTC(2026, 10, 2, 5),
		]);
		expect(entries.map((e) => e.payload.kind)).toEqual([
			"fact",
			"fact",
			"streak-at-risk",
			"fact",
		]);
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
			snapshot({ current: 4 }, null, { achievement: BADGE, letter: LETTER }),
			snapshot({ current: 4 }, null, { achievement: BADGE }),
			snapshot({ current: 4, freezeCoversToday: true }),
			snapshot({ current: 2 }, null, {
				plus: true,
				quote: { curated: { text: "Curated." }, personal: { text: "Mine." } },
				sparks: { balance: 40, latestBadge: LATEST },
				week: weekOf("2026-01-04", "2026-01-05"),
			}),
			snapshot({ current: 2 }, null, { week: weekOf("2026-01-04") }),
		].flatMap((s) => widgetTimeline(s, NOON_UTC).map((e) => e.payload)),
	];

	it("allows only display fields, never a session, feeling or domain field", () => {
		expect([...WIDGET_PAYLOAD_KEYS].sort()).toEqual([
			"actionLabel",
			"actionUrl",
			"artDirectory",
			"detail",
			"eyebrow",
			"headline",
			"headlineShort",
			"kind",
			"lockCount",
			"lockCountKind",
			"lockCountLabel",
			"lockHeadline",
			"lockInline",
			"lockTitle",
			"palette",
			"pinned",
			"quickActions",
			"streak",
			"todayCounts",
			"url",
			"week",
		]);
	});

	it("pins only to the five settings' things, each drawn from display fields alone (#956)", () => {
		expect([...PINNED_VIEW_KEYS].sort()).toEqual([
			"detail",
			"eyebrow",
			"headline",
			"headlineShort",
			"kind",
			"lockCount",
			"lockCountKind",
			"lockCountLabel",
			"lockHeadline",
			"lockInline",
			"lockTitle",
		]);
		for (const payload of payloads) {
			expect(Object.keys(payload.pinned).sort()).toEqual([
				"daysShowedUp",
				"quote",
				"sparks",
				"streak",
			]);
			for (const view of Object.values(payload.pinned)) {
				expect(Object.keys(view).sort()).toEqual([...PINNED_VIEW_KEYS].sort());
			}
			expect(Object.keys(payload.quickActions).sort()).toEqual([
				"checkIn",
				"sit",
				"talk",
				"vent",
			]);
			for (const action of Object.values(payload.quickActions)) {
				expect(Object.keys(action).sort()).toEqual(["label", "url"]);
			}
		}
	});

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

	it("never carries the badge art or the snapshot's ids beyond the links", () => {
		for (const payload of payloads) {
			expect(JSON.stringify(payload)).not.toContain("example.test");
		}
	});

	it("draws the week from display fields alone, never its dates (#957)", () => {
		expect([...WIDGET_WEEK_KEYS].sort()).toEqual([
			"actionLabel",
			"days",
			"spoken",
			"state",
			"summary",
			"title",
			"url",
		]);
		for (const payload of payloads) {
			expect(Object.keys(payload.week).sort()).toEqual(
				[...WIDGET_WEEK_KEYS].sort()
			);
			for (const day of payload.week.days) {
				expect(Object.keys(day).sort()).toEqual(["label", "showedUp", "today"]);
				expect(typeof day.showedUp).toBe("boolean");
				expect(typeof day.today).toBe("boolean");
			}
			expect(JSON.stringify(payload.week)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
		}
	});

	it("holds only display-ready text and colours", () => {
		for (const payload of payloads) {
			const { palette, pinned, quickActions, todayCounts, week, ...text } =
				payload;
			// The one flag: whether the lock screen's ring is closed.
			expect(typeof todayCounts).toBe("boolean");
			const { days, ...weekText } = week;
			const strings = [
				...Object.values(text),
				...Object.values(pinned).flatMap(Object.values),
				...Object.values(quickActions).flatMap(Object.values),
				...Object.values(weekText),
				...days.map((day) => day.label),
			];
			for (const value of strings) {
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

describe("the eyebrow and the streak chip", () => {
	it("labels each headline by what it is, never by anything in it", () => {
		const eyebrows = [
			snapshot({ current: 3 }, waiting({ cardText: WORDS })),
			snapshot({ current: 4 }, null, { letter: LETTER }),
			snapshot({ current: 4 }, null, { achievement: BADGE }),
			snapshot({ current: 6 }),
			snapshot({ daysShowedUp: 2 }),
			snapshot(),
		].map((s) => nowEntry(s).eyebrow);
		expect(eyebrows).toEqual([
			"Check-in",
			"Letter",
			"New badge",
			"Your streak",
			"Showing up",
			"Showing up",
		]);
		expect(nowEntry(snapshot({ current: 4 }), EVENING_UTC).eyebrow).toBe(
			"Today"
		);
		expect(neutralPayload().eyebrow).toBe("Xolace");
	});

	it("labels what a pinned widget shows by its thing", () => {
		const { pinned } = nowEntry(snapshot({ current: 2, daysShowedUp: 5 }));
		expect(pinned.streak.eyebrow).toBe("Your streak");
		expect(pinned.daysShowedUp.eyebrow).toBe("Showing up");
		expect(pinned.sparks.eyebrow).toBe("Sparks");
		expect(pinned.quote.eyebrow).toBe("Today's quote");
	});

	it("carries the lit streak's number alone, and nothing while none is lit", () => {
		expect(nowEntry(snapshot({ current: 12 })).streak).toBe("12");
		expect(nowEntry(snapshot({ daysShowedUp: 9 })).streak).toBe("");
		expect(neutralPayload().streak).toBe("");
	});

	it("leaves the art's folder to the app, which copies the art first", () => {
		expect(nowEntry(snapshot({ current: 12 })).artDirectory).toBe("");
		expect(neutralPayload().artDirectory).toBe("");
	});
});

/** About two lines of the lock screen's rectangle, in its headline font. */
const RECTANGLE_MAX = 28;
/** What fits beside the date before iOS truncates the inline line. */
const INLINE_MAX = 20;
/** What the circle holds without shrinking much: a four-digit count. */
const CIRCLE_MAX = 4;

describe("the lock screen (#955)", () => {
	it("reads 'Day N · Xolace' inline while a streak is lit", () => {
		expect(nowEntry(snapshot({ current: 6 })).lockInline).toBe(
			"Day 6 · Xolace"
		);
	});

	it("reads days showed up inline when the streak is 0, never a 0", () => {
		expect(nowEntry(snapshot({ daysShowedUp: 12 })).lockInline).toBe(
			"12 days · Xolace"
		);
		expect(nowEntry(snapshot({ daysShowedUp: 1 })).lockInline).toBe(
			"1 day · Xolace"
		);
	});

	it("reads only 'Xolace' inline before a first day, and when signed out", () => {
		expect(nowEntry(snapshot()).lockInline).toBe("Xolace");
		expect(neutralPayload().lockInline).toBe("Xolace");
	});

	it("keeps the showing-up fact inline whichever headline leads", () => {
		const leads = [
			snapshot({ current: 6 }, waiting({ cardText: WORDS })),
			snapshot({ current: 6 }, null, { letter: LETTER }),
			snapshot({ current: 6 }),
			snapshot({ current: 6 }, null, { achievement: BADGE }),
		].map((s) => nowEntry(s, EVENING_UTC).lockInline);
		expect(new Set(leads)).toEqual(new Set(["Day 6 · Xolace"]));
	});

	it("puts the streak in the circle, captioned 'Day'", () => {
		const payload = nowEntry(snapshot({ current: 6, daysShowedUp: 20 }));
		expect([payload.lockCountLabel, payload.lockCount]).toEqual(["Day", "6"]);
	});

	it("puts days showed up in the circle when the streak is 0, never a 0", () => {
		const days = (n: number) => {
			const payload = nowEntry(snapshot({ daysShowedUp: n }));
			return [payload.lockCountLabel, payload.lockCount];
		};
		expect(days(12)).toEqual(["Days", "12"]);
		expect(days(1)).toEqual(["Day", "1"]);
	});

	it("leaves the circle without a number before a first day, and when signed out", () => {
		for (const payload of [nowEntry(snapshot()), neutralPayload()]) {
			expect([payload.lockCountLabel, payload.lockCount]).toEqual(["", ""]);
		}
	});

	it("lets the circle's streak lapse at midnight like the rest of the widget", () => {
		const entries = widgetTimeline(
			snapshot({ current: 6, daysShowedUp: 20 }),
			NOON_UTC
		);
		const midnight = entries.find(
			(e) => e.date.getTime() === Date.UTC(2026, 0, 6)
		);
		expect(entries[0].payload.lockCount).toBe("6");
		expect(midnight?.payload.lockCount).toBe("20");
		expect(midnight?.payload.lockInline).toBe("20 days · Xolace");
	});

	it("has a short headline for the rectangle, in the headline's priority", () => {
		const rectangles = [
			snapshot({ current: 4 }, waiting(), { letter: LETTER }),
			snapshot({ current: 4 }, null, { achievement: BADGE, letter: LETTER }),
			snapshot({ current: 4 }, null, { achievement: BADGE }),
			snapshot({ current: 4, showedUpToday: true }, null, {
				achievement: BADGE,
			}),
			snapshot({ current: 4, showedUpToday: true }),
			snapshot({ daysShowedUp: 12 }),
			snapshot(),
		].map((s) => nowEntry(s, EVENING_UTC).lockHeadline);
		expect(rectangles).toEqual([
			"A check-in is waiting",
			"A letter came for you",
			"Still time to show up today",
			"A new badge is yours",
			"Day 4",
			"12 days showed up",
			"Your first day starts here",
		]);
		expect(neutralPayload().lockHeadline).toBe("Open Xolace");
		expect(welcomePayload().lockHeadline).toBe("Welcome to Xolace");
	});

	it("titles the rectangle with the showing-up fact and names its count, whichever headline leads", () => {
		const facts = [
			snapshot({ current: 6, daysShowedUp: 20 }, waiting()),
			snapshot({ daysShowedUp: 12 }, null, { letter: LETTER }),
			snapshot({ daysShowedUp: 1 }),
			snapshot(),
		].map((s) => {
			const payload = nowEntry(s, EVENING_UTC);
			return [payload.lockTitle, payload.lockCountKind];
		});
		expect(facts).toEqual([
			["Day 6", "streak"],
			["12 days", "days"],
			["1 day", "days"],
			["", ""],
		]);
		expect([
			neutralPayload().lockTitle,
			neutralPayload().lockCountKind,
		]).toEqual(["", ""]);
	});

	it("closes the circle's ring once today counts, and opens it again at midnight", () => {
		const entries = widgetTimeline(
			snapshot({ current: 6, showedUpToday: true }),
			NOON_UTC
		);
		const midnight = entries.find(
			(e) => e.date.getTime() === Date.UTC(2026, 0, 6)
		);
		expect(entries[0].payload.todayCounts).toBe(true);
		expect(midnight?.payload.todayCounts).toBe(false);
		expect(nowEntry(snapshot({ current: 6 })).todayCounts).toBe(false);
		expect(neutralPayload().todayCounts).toBe(false);
	});

	it("never puts a follow-up's words in the rectangle, only that a check-in waits", () => {
		const withWords = nowEntry(snapshot({}, waiting({ cardText: WORDS })));
		const restricted = nowEntry(snapshot({}, waiting()));
		expect(withWords.headline).toBe(WORDS);
		for (const payload of [withWords, restricted]) {
			expect(payload.lockHeadline).toBe("A check-in is waiting");
		}
	});

	it("fits every lock-screen line in its family, years of showing up included", () => {
		const longTitle = {
			...BADGE,
			title: "A badge with a very long title indeed",
		};
		const payloads = [
			neutralPayload(),
			welcomePayload(),
			...[
				snapshot({ current: 1200, daysShowedUp: 1500 }),
				snapshot({ current: 1200 }, null, { achievement: longTitle }),
				snapshot({ daysShowedUp: 1500 }, null, { letter: LETTER }),
				snapshot({ current: 999 }),
				snapshot({ daysShowedUp: 9999 }, waiting({ cardText: WORDS })),
				snapshot(),
			].flatMap((s) => widgetTimeline(s, NOON_UTC).map((e) => e.payload)),
		];
		for (const payload of payloads) {
			expect(payload.lockHeadline.length).toBeLessThanOrEqual(RECTANGLE_MAX);
			expect(payload.lockInline.length).toBeLessThanOrEqual(INLINE_MAX);
			expect(payload.lockCount.length).toBeLessThanOrEqual(CIRCLE_MAX);
			expect(payload.lockCountLabel.length).toBeLessThanOrEqual(CIRCLE_MAX);
		}
	});
});

describe("a pinned widget (#956)", () => {
	it("pinned to the streak, shows the streak with the quick action chosen", () => {
		const payload = nowEntry(snapshot({ current: 6, daysShowedUp: 20 }));
		expect(payload.pinned.streak).toMatchObject({
			headline: "Day 6",
			headlineShort: "Day 6",
			kind: "fact",
			lockCount: "6",
			lockInline: "Day 6 · Xolace",
		});
		expect(payload.quickActions).toEqual({
			checkIn: { label: "Check in", url: "xolace://reflect?from=widget" },
			sit: { label: "Sit", url: "xolace://sit-with-this?from=widget" },
			talk: { label: "Talk", url: "xolace://talk?from=widget" },
			vent: { label: "Vent", url: VENT },
		});
	});
});

const LATEST = { achievementId: "first-session", title: "First session" };
const CURATED = { text: "Rest is part of the work." };
const PERSONAL = { text: "You kept going on Tuesday." };

describe("what each pinned widget shows (#956)", () => {
	it("pinned to days showed up, shows them, not the streak", () => {
		const view = nowEntry(
			snapshot({ current: 6, daysShowedUp: 20, showedUpToday: true })
		).pinned.daysShowedUp;
		expect(view).toMatchObject({
			detail: C.detail.showedUp,
			headline: "20 days showed up",
			headlineShort: "20 days",
			lockCount: "20",
			lockCountLabel: "Days",
		});
	});

	it("pinned to the streak with none going, offers a start, never a 0", () => {
		const view = nowEntry(snapshot({ daysShowedUp: 9 })).pinned.streak;
		expect(view.headline).toBe("A new streak starts today");
		expect(view.lockCount).toBe("");
		expect(JSON.stringify(view)).not.toMatch(/\b0\b/);
	});

	it("pinned to sparks, shows the balance and the latest badge", () => {
		const view = nowEntry(
			snapshot({}, null, { sparks: { balance: 45, latestBadge: LATEST } })
		).pinned.sparks;
		expect(view).toMatchObject({
			detail: "Latest: First session",
			headline: "45 sparks",
			headlineShort: "45 sparks",
			lockCount: "45",
			lockCountKind: "sparks",
			lockCountLabel: "Sparks",
			lockInline: "45 sparks · Xolace",
			lockTitle: "45 sparks",
		});
		const noBadge = nowEntry(
			snapshot({}, null, { sparks: { balance: 1, latestBadge: null } })
		).pinned.sparks;
		expect(noBadge.headline).toBe("1 spark");
		expect(noBadge.detail).toBe("");
	});

	it("takes the quote down at the UTC midnight that ends its day, with the app closed", () => {
		// Los Angeles: UTC midnight is 16:00 local, before the local midnight.
		const entries = widgetTimeline(
			snapshot({ timezone: "America/Los_Angeles" }, null, {
				plus: true,
				quote: { curated: CURATED, personal: PERSONAL },
			}),
			NOON_UTC
		);
		const quoteDayEnds = Date.UTC(2026, 0, 6);
		const before = entries.filter((e) => e.date.getTime() < quoteDayEnds);
		const after = entries.filter((e) => e.date.getTime() >= quoteDayEnds);
		expect(after[0]?.date.getTime()).toBe(quoteDayEnds);
		for (const entry of before) {
			expect(entry.payload.pinned.quote.headline).toBe(PERSONAL.text);
		}
		for (const entry of after) {
			expect(entry.payload.pinned.quote.headline).toBe(
				"Today's quote is on its way"
			);
		}
	});

	it("pinned to today's quote, shows a free user the curated one", () => {
		const view = nowEntry(
			snapshot({}, null, { quote: { curated: CURATED, personal: null } })
		).pinned.quote;
		expect(view).toMatchObject({
			detail: "Today's quote",
			headline: CURATED.text,
			headlineShort: CURATED.text,
			kind: "quote",
			lockHeadline: CURATED.text,
		});
	});

	it("pinned to today's quote, shows a Plus user their own", () => {
		const view = nowEntry(
			snapshot({}, null, {
				plus: true,
				quote: { curated: CURATED, personal: PERSONAL },
			})
		).pinned.quote;
		expect(view.headline).toBe(PERSONAL.text);
		expect(view.detail).toBe("Your quote for today");
	});

	it("says today's quote is on its way before one is picked", () => {
		const view = nowEntry(snapshot()).pinned.quote;
		expect(view.headline).toBe("Today's quote is on its way");
		expect(view.kind).toBe("quote");
	});

	it("draws a quote's dashes as the app does", () => {
		const view = nowEntry(
			snapshot({}, null, {
				quote: { curated: { text: "Slow down — breathe." }, personal: null },
			})
		).pinned.quote;
		expect(view.headline).toBe("Slow down, breathe.");
	});
});

describe("a pinned widget's quick action (#956)", () => {
	it("opens the waiting check-in from Check in, else Reflect", () => {
		const card = waiting();
		expect(
			nowEntry(snapshot({ current: 2 }, card)).quickActions.checkIn.url
		).toBe(`xolace://check-in?cardId=${card.cardId}&from=widget`);
		expect(nowEntry(snapshot({ current: 2 })).quickActions.checkIn.url).toBe(
			"xolace://reflect?from=widget"
		);
	});

	it("tags every quick action's link from=widget, in every entry", () => {
		const s = snapshot({ current: 3 }, waiting(), { letter: LETTER });
		for (const { payload } of widgetTimeline(s, NOON_UTC)) {
			for (const action of Object.values(payload.quickActions)) {
				expect(action.url).toMatch(/^xolace:\/\/[^?]*\?(.+&)?from=widget$/);
			}
		}
	});
});

describe("a pinned widget never switches to Xolace's headline (#956)", () => {
	it("keeps to its thing while Xolace would speak first", () => {
		const busy = snapshot(
			{ current: 3, daysShowedUp: 8 },
			waiting({ cardText: WORDS }),
			{
				achievement: BADGE,
				letter: LETTER,
				quote: { curated: CURATED, personal: null },
				sparks: { balance: 12, latestBadge: LATEST },
			}
		);
		const entries = widgetTimeline(busy, NOON_UTC);
		// Xolace's own headline moves through the follow-up, the evening and more.
		expect(new Set(entries.map((e) => e.payload.kind)).size).toBeGreaterThan(1);
		for (const { payload } of entries) {
			for (const view of Object.values(payload.pinned)) {
				expect(["fact", "quote"]).toContain(view.kind);
				expect(JSON.stringify(view)).not.toContain(WORDS);
				expect(view.headline).not.toBe(C.followUp.waiting);
				expect(view.headline).not.toBe(C.letter.headline);
				expect(view.headline).not.toBe(C.streakAtRisk.headline);
				expect(view.headline).not.toBe(BADGE.title);
			}
		}
		expect(entries[0].payload.pinned.streak.headline).toBe("Day 3");
		expect(entries[0].payload.pinned.quote.headline).toBe(CURATED.text);
	});

	it("lets a pinned streak lapse at midnight like the rest of the widget", () => {
		const entries = widgetTimeline(
			snapshot({ current: 4, daysShowedUp: 4 }),
			NOON_UTC
		);
		const midnight = Date.UTC(2026, 0, 6);
		const after = entries.find((e) => e.date.getTime() === midnight);
		expect(entries[0].payload.pinned.streak.headline).toBe("Day 4");
		expect(after?.payload.pinned.streak.headline).toBe(
			"A new streak starts today"
		);
		expect(after?.payload.pinned.daysShowedUp.headline).toBe(
			"4 days showed up"
		);
	});

	it("shows nothing personal pinned once signed out, and opens the app", () => {
		const payload = neutralPayload();
		for (const view of Object.values(payload.pinned)) {
			expect(view.headline).toBe("Open Xolace");
			expect(view.lockCount).toBe("");
		}
		for (const action of Object.values(payload.quickActions)) {
			expect(action).toEqual({ label: "Open", url: "xolace://?from=widget" });
		}
	});
});

describe("the settings a placed widget keeps (#956)", () => {
	const { parameters } = XOLACE_WIDGET_CONFIGURATION;
	const values = (name: "show" | "quickAction") =>
		parameters[name]?.values.map((option) => option.value);

	it("never renames a setting or a value placed widgets have stored", () => {
		// Only append: a placed widget refers to these by name.
		expect(Object.keys(parameters)).toEqual(["show", "quickAction"]);
		expect(values("show")).toEqual([
			"xolace",
			"streak",
			"daysShowedUp",
			"sparks",
			"quote",
		]);
		expect(values("quickAction")).toEqual(["vent", "talk", "sit", "checkIn"]);
		expect(parameters.show?.default).toBe("xolace");
		expect(parameters.quickAction?.default).toBe("vent");
	});

	it("has a view for every pinned value and a link for every quick action", () => {
		const payload = nowEntry(snapshot({ current: 2 }));
		expect(Object.keys(payload.pinned).sort()).toEqual(
			(values("show") ?? []).filter((value) => value !== "xolace").sort()
		);
		expect(Object.keys(payload.quickActions).sort()).toEqual(
			[...(values("quickAction") ?? [])].sort()
		);
	});
});

const PLUS_SCREEN = "xolace://upgrade?surface=widget&from=widget";

describe("the large widget's week (#957)", () => {
	const plusWeek = (
		streak: Partial<WidgetSnapshot["streak"]>,
		week: WidgetSnapshot["week"]
	) => snapshot(streak, null, { plus: true, week });

	it("shows Plus the last 7 days, oldest first, today last, each showed up or not", () => {
		const { week } = nowEntry(
			plusWeek(
				{ current: 2, daysShowedUp: 3, showedUpToday: true },
				weekOf("2025-12-31", "2026-01-04", "2026-01-05")
			)
		);
		expect(week.state).toBe("open");
		expect(week.title).toBe("Your week");
		// 30 Dec 2025 was a Tuesday; 5 Jan 2026 a Monday.
		expect(week.days).toEqual([
			{ label: "T", showedUp: false, today: false },
			{ label: "W", showedUp: true, today: false },
			{ label: "T", showedUp: false, today: false },
			{ label: "F", showedUp: false, today: false },
			{ label: "S", showedUp: false, today: false },
			{ label: "S", showedUp: true, today: false },
			{ label: "M", showedUp: true, today: true },
		]);
		expect(week.summary).toBe("3 of the last 7 days");
		expect(week.spoken).toBe(
			"You showed up 3 of the last 7 days: Wednesday, Sunday and today."
		);
	});

	it("keeps Xolace's headline and quick action beside the week", () => {
		const payload = nowEntry(
			plusWeek({ current: 1, daysShowedUp: 1 }, weekOf("2026-01-04"))
		);
		expect(payload.headline).toBe("Day 1");
		expect(payload.actionUrl).toBe(VENT);
		expect(payload.week.actionLabel).toBe("");
		expect(payload.week.url).toBe("");
	});

	it("never counts a missed day as a loss", () => {
		const empty = nowEntry(plusWeek({ daysShowedUp: 5 }, weekOf())).week;
		expect(empty.summary).toBe("Your week starts here");
		expect(empty.spoken).toBe("Your week starts here.");
		const full = nowEntry(
			plusWeek(
				{ current: 7, daysShowedUp: 7, showedUpToday: true },
				weekOf(
					"2025-12-30",
					"2025-12-31",
					"2026-01-01",
					"2026-01-02",
					"2026-01-03",
					"2026-01-04",
					"2026-01-05"
				)
			)
		).week;
		expect(full.summary).toBe("Every day this week");
	});

	it("gives a free user the locked state, linking to the Plus screen from the widget", () => {
		const { week } = nowEntry(
			snapshot({ current: 2 }, null, { week: weekOf("2026-01-04") })
		);
		expect(week.state).toBe("locked");
		expect(week.url).toBe(PLUS_SCREEN);
		expect(week.actionLabel).toBe("See Xolace+");
		expect(week.summary).toMatch(/Xolace\+/);
		// The locked state draws none of the days.
		expect(week.days).toEqual([]);
	});

	it("follows Plus both ways: subscribing opens the week, cancelling locks it", () => {
		const free = snapshot({ current: 2 }, null, { week: weekOf("2026-01-04") });
		expect(nowEntry(free).week.state).toBe("locked");
		expect(nowEntry({ ...free, plus: true }).week.state).toBe("open");
		expect(nowEntry({ ...free, plus: false }).week.state).toBe("locked");
	});

	it("moves on a day at local midnight: today stops counting and a new today begins", () => {
		const s = plusWeek(
			{ current: 1, daysShowedUp: 1, showedUpToday: true },
			weekOf("2026-01-05")
		);
		const entries = widgetTimeline(s, NOON_UTC);
		const midnight = Date.UTC(2026, 0, 6);
		const atMidnight = entries.find((e) => e.date.getTime() === midnight);
		expect(atMidnight?.payload.week.days.map((d) => d.label)).toEqual([
			"W",
			"T",
			"F",
			"S",
			"S",
			"M",
			"T",
		]);
		expect(atMidnight?.payload.week.days.at(-2)).toEqual({
			label: "M",
			showedUp: true,
			today: false,
		});
		expect(atMidnight?.payload.week.days.at(-1)).toEqual({
			label: "T",
			showedUp: false,
			today: true,
		});
		expect(atMidnight?.payload.week.summary).toBe("1 of the last 7 days");
	});

	it("judges today by the user's timezone, as the server sent it", () => {
		// 12:00 UTC on the 5th is 01:00 on the 6th in Auckland; the server's
		// week already ends on the 6th there.
		const days = [
			"2025-12-31",
			"2026-01-01",
			"2026-01-02",
			"2026-01-03",
			"2026-01-04",
			"2026-01-05",
			"2026-01-06",
		].map((dayKey) => ({ dayKey, showedUp: dayKey === "2026-01-05" }));
		const { week } = nowEntry(
			plusWeek(
				{ current: 1, daysShowedUp: 1, timezone: "Pacific/Auckland" },
				days
			)
		);
		expect(week.days.at(-1)).toEqual({
			label: "T",
			showedUp: false,
			today: true,
		});
		expect(week.days.at(-2)).toEqual({
			label: "M",
			showedUp: true,
			today: false,
		});
	});

	it("keeps moving a day each midnight for a week with the app closed, then calls no day today", () => {
		const entries = widgetTimeline(
			plusWeek(
				{ current: 1, daysShowedUp: 1, showedUpToday: true },
				weekOf("2026-01-05")
			),
			NOON_UTC
		);
		const weekAt = (day: number) =>
			entries.find((e) => e.date.getTime() === Date.UTC(2026, 0, day))?.payload
				.week;
		// Three days on, Monday the 5th is still in the week, and Thursday is today.
		expect(weekAt(8)?.days.map((d) => d.label)).toEqual([
			"F",
			"S",
			"S",
			"M",
			"T",
			"W",
			"T",
		]);
		expect(weekAt(8)?.days.at(-1)?.today).toBe(true);
		expect(weekAt(8)?.summary).toBe("1 of the last 7 days");
		// Seven days on, the 5th has aged out: nothing showed up, Monday the 12th is today.
		expect(weekAt(12)?.days.at(-1)).toEqual({
			label: "M",
			showedUp: false,
			today: true,
		});
		expect(weekAt(12)?.summary).toBe("Your week starts here");
		// The timeline ends on a week that names no day, never a stale today.
		const last = entries.at(-1);
		expect(last?.date.getTime()).toBe(Date.UTC(2026, 0, 13));
		expect(last?.payload.week.days).toEqual([]);
		expect(last?.payload.week.summary).toBe("Your week starts here");
	});

	it("shows nothing of a week while signed out or before the app has run", () => {
		for (const payload of [neutralPayload(), welcomePayload()]) {
			expect(payload.week.state).toBe("none");
			expect(payload.week.days).toEqual([]);
			expect(payload.week.url).toBe("");
		}
	});
});
