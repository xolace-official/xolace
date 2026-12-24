import { describe, expect, it } from "vitest";
import {
	neutralPayload,
	WIDGET_PAYLOAD_KEYS,
	type WidgetPayload,
} from "@/lib/widgets/payload";
import { XOLACE_WIDGET_CONFIGURATION } from "@/lib/widgets/widget-configuration";
import type { WidgetSnapshot } from "./widget-headline";
import { widgetTimeline } from "./widget-model";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
/** Monday 5 January 2026, noon UTC. */
const NOON_UTC = Date.UTC(2026, 0, 5, 12);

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

type FollowUp = NonNullable<WidgetSnapshot["followUp"]>;
const CARD_ID = "k57abc123def" as FollowUp["cardId"];
const WORDS = "Your last session sounded heavy. How's it sitting now?";

const waiting = (fields: Partial<FollowUp> = {}): FollowUp => ({
	cardId: CARD_ID,
	waitingFrom: NOON_UTC - HOUR,
	waitingUntil: NOON_UTC + 3 * 24 * HOUR,
	...fields,
});

type Letter = NonNullable<WidgetSnapshot["letter"]>;
type Achievement = NonNullable<WidgetSnapshot["achievement"]>;
const LETTER: Letter = { letterId: "j97letter1" as Letter["letterId"] };
const BADGE: Achievement = {
	achievementId: "streak-10",
	art: { fallback: false, thumbhash: null, url: "https://example.test/b.webp" },
	id: "n17badge1" as Achievement["id"],
	title: "10-day streak",
};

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

	it("writes exactly the allowed keys, nothing from the snapshot", () => {
		for (const payload of payloads) {
			expect(Object.keys(payload).sort()).toEqual(
				[...WIDGET_PAYLOAD_KEYS].sort()
			);
		}
	});
});

describe("the lock screen (#955)", () => {
	it("never puts a follow-up's words in the rectangle, only that a check-in waits", () => {
		const withWords = nowEntry(snapshot({}, waiting({ cardText: WORDS })));
		const restricted = nowEntry(snapshot({}, waiting()));
		expect(withWords.headline).toBe(WORDS);
		for (const payload of [withWords, restricted]) {
			expect(payload.lockHeadline).toBe("A check-in is waiting");
		}
		expect(withWords.lockHeadline).not.toContain(WORDS);
	});
});

const LATEST = { achievementId: "first-session", title: "First session" };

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
});

describe("the large widget's week (#957)", () => {
	it("follows Plus both ways: subscribing opens the week, cancelling locks it", () => {
		const free = snapshot({ current: 2 }, null, { week: weekOf("2026-01-04") });
		expect(nowEntry(free).week.state).toBe("locked");
		expect(nowEntry({ ...free, plus: true }).week.state).toBe("open");
		expect(nowEntry({ ...free, plus: false }).week.state).toBe("locked");
	});
});
