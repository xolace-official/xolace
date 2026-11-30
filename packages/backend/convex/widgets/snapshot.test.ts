// @vitest-environment edge-runtime
/**
 * #952: the widget snapshot, everything a home-screen widget may show for the
 * signed-in user. Widgets are a public surface (ADR 0005), so what can go wrong
 * is mostly a leak: an anonymous caller reads someone's streak, or one user's
 * showing up appears in another's snapshot. Then the streak itself: "showed up
 * today" judged on the server's UTC day instead of the user's, a day only a
 * zero-weight action touched counted as showing up, or a lapsed streak hiding
 * the days showed up the widget falls back to.
 *
 * #953: the waiting follow-up. The leak that matters most: card text from an
 * acute, escalation-derived or domain-naming card reaching the phone, where
 * the widget could draw it on the home screen (ADR 0005, exception 1).
 *
 * #954: the rest of what the widget may say. A letter's words leaking, an
 * opened letter or a badge already seen still offered, another user's letter
 * or badge appearing; and the times the widget flips on its own: a freeze that
 * keeps the streak past midnight, and when a waiting card stops waiting.
 *
 * #956: what a pinned widget shows. The leak here is a free user's personal
 * quote, which is Xolace+, reaching the widget.
 *
 * #957: the large "your week" widget. Its seven days judged on the server's
 * UTC calendar instead of the user's, a window that ends before today or runs
 * eight days, or a day that didn't count (a zero-weight action) drawn as one.
 */
import type { WorkflowId } from "@convex-dev/workflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { awardAchievement } from "../achievements/award";
import type { AchievementId } from "../achievements/catalog";
import type { ActivityActionType } from "../streaks/activityLog";
import { expectCode, seedSession } from "../test/fixtures.helpers";
import {
	asNewUser,
	asUnauthed,
	type SeededUser,
} from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
const stub = vi.hoisted(() => ({ isPlus: false }));

vi.mock("../revenuecat", () => revenuecatMock(() => stub.isPlus));

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Monday 5 January 2026, noon UTC. */
const BASE = Date.UTC(2026, 0, 5, 12);

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(BASE);
	stub.isPlus = false;
});
afterEach(() => {
	vi.useRealTimers();
});

const snapshotOf = (user: SeededUser) =>
	user.t.query(api.widgets.snapshot.get, {});

const record = (
	user: SeededUser,
	at: number,
	actionType: ActivityActionType = "vent"
) =>
	user.root.mutation(internal.streaks.manual.recordActivityManual, {
		actionType,
		emotionalProfileId: user.profileId,
		timestamp: at,
	});

const setTimezone = (user: SeededUser, timezone: string) =>
	user.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (!prefs) {
			throw new Error("getOrCreate made no preferences row");
		}
		await ctx.db.patch("preferences", prefs._id, {
			notifications: { ...prefs.notifications, timezone },
		});
	});

describe("widgets.snapshot.get (#952)", () => {
	it("refuses a caller who isn't signed in", async () => {
		await expectCode(
			() => asUnauthed().query(api.widgets.snapshot.get, {}),
			"not_authenticated"
		);
	});

	it("a brand-new user has nothing to show yet", async () => {
		const user = await asNewUser();
		expect(await snapshotOf(user)).toEqual({
			// A new user's Joined badge, until the app shows it.
			achievement: expect.objectContaining({ achievementId: "joined" }),
			followUp: null,
			letter: null,
			plus: false,
			quote: { curated: null, personal: null },
			// Joined's sparks, and Joined as the latest badge.
			sparks: {
				balance: 10,
				latestBadge: { achievementId: "joined", title: "Joined Xolace" },
			},
			streak: {
				current: 0,
				daysShowedUp: 0,
				freezeCoversToday: false,
				showedUpToday: false,
				timezone: "UTC",
			},
			week: [
				{ dayKey: "2025-12-30", showedUp: false },
				{ dayKey: "2025-12-31", showedUp: false },
				{ dayKey: "2026-01-01", showedUp: false },
				{ dayKey: "2026-01-02", showedUp: false },
				{ dayKey: "2026-01-03", showedUp: false },
				{ dayKey: "2026-01-04", showedUp: false },
				{ dayKey: "2026-01-05", showedUp: false },
			],
		});
	});

	it("showing up today lights the streak and counts today", async () => {
		const user = await asNewUser();
		await record(user, BASE - DAY);
		await record(user, BASE - HOUR);
		expect((await snapshotOf(user)).streak).toEqual({
			current: 2,
			daysShowedUp: 2,
			freezeCoversToday: false,
			showedUpToday: true,
			timezone: "UTC",
		});
	});

	it("yesterday keeps the streak lit, but today doesn't count yet", async () => {
		const user = await asNewUser();
		await record(user, BASE - DAY);
		const { streak } = await snapshotOf(user);
		expect(streak.current).toBe(1);
		expect(streak.showedUpToday).toBe(false);
	});

	it("a day a data wipe emptied still counts, as the streak does", async () => {
		const user = await asNewUser();
		await record(user, BASE - HOUR);
		// The wipe deletes the activity rows but keeps lastShowedUpDay.
		await user.root.run(async (ctx) => {
			const rows = await ctx.db
				.query("activity_log")
				.withIndex("by_emotionalProfileId_and_dayKey_and_actionType", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.collect();
			for (const row of rows) {
				await ctx.db.delete("activity_log", row._id);
			}
		});
		expect((await snapshotOf(user)).streak.showedUpToday).toBe(true);
	});

	it("a day only a zero-weight action touched isn't showing up", async () => {
		const user = await asNewUser();
		await record(user, BASE - HOUR, "quotes");
		const { streak } = await snapshotOf(user);
		expect(streak.showedUpToday).toBe(false);
		expect(streak.daysShowedUp).toBe(0);
	});

	it("a lapsed streak still reports the days showed up", async () => {
		const user = await asNewUser();
		await record(user, BASE - 5 * DAY);
		await record(user, BASE - 4 * DAY);
		expect((await snapshotOf(user)).streak).toMatchObject({
			current: 0,
			daysShowedUp: 2,
			showedUpToday: false,
		});
	});

	it("'today' is the user's local day, not the server's", async () => {
		const user = await asNewUser();
		await setTimezone(user, "Asia/Tokyo");
		// 20:00 UTC on the 5th is 05:00 on the 6th in Tokyo.
		await record(user, BASE + 8 * HOUR);

		// 10:00 UTC on the 6th: still the 6th in Tokyo (19:00).
		vi.setSystemTime(BASE + DAY - 2 * HOUR);
		expect((await snapshotOf(user)).streak).toEqual({
			current: 1,
			daysShowedUp: 1,
			freezeCoversToday: false,
			showedUpToday: true,
			timezone: "Asia/Tokyo",
		});

		// 16:00 UTC on the 6th is 01:00 on the 7th in Tokyo: a new local day.
		vi.setSystemTime(BASE + DAY + 4 * HOUR);
		const { streak } = await snapshotOf(user);
		expect(streak.showedUpToday).toBe(false);
		expect(streak.current).toBe(1);
	});

	it("never shows another user's showing up", async () => {
		const first = await asNewUser(1);
		const second = await asNewUser(2, first.root);
		await record(second, BASE - DAY);
		await record(second, BASE - HOUR);

		expect((await snapshotOf(first)).streak).toMatchObject({
			current: 0,
			daysShowedUp: 0,
			showedUpToday: false,
		});
		expect((await snapshotOf(second)).streak).toMatchObject({
			current: 2,
			daysShowedUp: 2,
			showedUpToday: true,
		});
		const firstWeek = (await snapshotOf(first)).week;
		expect(firstWeek.some((day) => day.showedUp)).toBe(false);
	});
});

describe("widgets.snapshot.get: the last 7 local days (#957)", () => {
	const showedUpDays = (week: { dayKey: string; showedUp: boolean }[]) =>
		week.filter((day) => day.showedUp).map((day) => day.dayKey);

	it("runs seven local days, oldest first, ending today, across a timezone boundary", async () => {
		const user = await asNewUser();
		await setTimezone(user, "Asia/Tokyo");
		// 16:00 UTC on 31 Dec is 01:00 on 1 Jan in Tokyo: the oldest day in the
		// window, though in UTC it would be the day before the window.
		await record(user, Date.UTC(2025, 11, 31, 16));
		// 14:00 UTC on 30 Dec is 23:00 on 30 Dec in Tokyo: one day too old.
		await record(user, Date.UTC(2025, 11, 30, 14));
		// 20:00 UTC on the 5th is 05:00 on the 6th in Tokyo.
		await record(user, BASE + 8 * HOUR);
		// 15:30 UTC on the 6th is 00:30 on the 7th in Tokyo: today, there.
		await record(user, BASE + DAY + 3 * HOUR + 30 * MINUTE);

		// 16:00 UTC on the 6th is 01:00 on the 7th in Tokyo.
		vi.setSystemTime(BASE + DAY + 4 * HOUR);
		const { streak, week } = await snapshotOf(user);
		expect(week.map((day) => day.dayKey)).toEqual([
			"2026-01-01",
			"2026-01-02",
			"2026-01-03",
			"2026-01-04",
			"2026-01-05",
			"2026-01-06",
			"2026-01-07",
		]);
		expect(showedUpDays(week)).toEqual([
			"2026-01-01",
			"2026-01-06",
			"2026-01-07",
		]);
		// Today's day agrees with the streak's "today".
		expect(streak.showedUpToday).toBe(true);
	});

	it("today is in the week before the user has shown up today", async () => {
		const user = await asNewUser();
		await record(user, BASE - DAY);
		const { week } = await snapshotOf(user);
		expect(week.at(-1)).toEqual({ dayKey: "2026-01-05", showedUp: false });
		expect(showedUpDays(week)).toEqual(["2026-01-04"]);
	});

	it("a day only a zero-weight action touched isn't a day showed up", async () => {
		const user = await asNewUser();
		await record(user, BASE - 2 * DAY, "quotes");
		await record(user, BASE - 3 * DAY, "quotes");
		await record(user, BASE - 3 * DAY + HOUR, "reflect");
		expect(showedUpDays((await snapshotOf(user)).week)).toEqual(["2026-01-02"]);
	});

	it("today still counts after a data wipe empties it, as the streak does", async () => {
		const user = await asNewUser();
		await record(user, BASE - HOUR);
		await user.root.run(async (ctx) => {
			const rows = await ctx.db
				.query("activity_log")
				.withIndex("by_emotionalProfileId_and_dayKey_and_actionType", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.collect();
			for (const row of rows) {
				await ctx.db.delete("activity_log", row._id);
			}
		});
		expect(showedUpDays((await snapshotOf(user)).week)).toEqual(["2026-01-05"]);
	});
});

const CARD_TEXT = "Your last session sounded heavy. How's it sitting now?";
let workflowSeq = 0;

async function seedCard(
	user: SeededUser,
	fields: Partial<Doc<"follow_up_cards">> = {}
): Promise<Id<"follow_up_cards">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		state: "completed",
	});
	workflowSeq += 1;
	return await user.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: CARD_TEXT,
			createdAt: BASE - 10 * HOUR,
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			readyAt: BASE - HOUR,
			sessionId,
			status: "ready",
			tier: "standard",
			workflowId: `wf_widget_${workflowSeq}` as WorkflowId,
			...fields,
		})
	);
}

describe("widgets.snapshot.get: the waiting follow-up (#953)", () => {
	it.each(["standard", "elevated"] as const)(
		"a %s card shows its own words",
		async (tier) => {
			const user = await asNewUser();
			const cardId = await seedCard(user, { tier });
			expect((await snapshotOf(user)).followUp).toEqual({
				cardId,
				cardText: CARD_TEXT,
				waitingFrom: BASE - HOUR,
				waitingUntil: BASE - HOUR + 3 * DAY,
			});
		}
	);

	it.each<[string, Partial<Doc<"follow_up_cards">>]>([
		["an acute card", { escalationDerived: true, tier: "acute" }],
		["an acute card not from an escalation", { tier: "acute" }],
		[
			"an escalation-derived standard card",
			{ escalationDerived: true, tier: "standard" },
		],
		[
			"an escalation-derived elevated card",
			{ escalationDerived: true, tier: "elevated" },
		],
		["a card naming a compounding domain", { compoundingDomain: "work" }],
	])("%s never sends its card text", async (_, fields) => {
		const user = await asNewUser();
		const cardId = await seedCard(user, fields);
		const snapshot = await snapshotOf(user);
		expect(snapshot.followUp).toEqual({
			cardId,
			waitingFrom: BASE - HOUR,
			waitingUntil: BASE - HOUR + 3 * DAY,
		});
		expect(JSON.stringify(snapshot)).not.toContain("sounded heavy");
		expect(JSON.stringify(snapshot)).not.toMatch(/work/i);
	});

	it("a shown card still unanswered is waiting from its first showing", async () => {
		const user = await asNewUser();
		const cardId = await seedCard(user, {
			firstShownAt: BASE - 2 * HOUR,
			shownAt: BASE - 30 * MINUTE,
			status: "shown",
		});
		expect((await snapshotOf(user)).followUp).toEqual({
			cardId,
			cardText: CARD_TEXT,
			waitingFrom: BASE - 2 * HOUR,
			// Three days from its first showing, whenever it last showed.
			waitingUntil: BASE - 2 * HOUR + 3 * DAY,
		});
	});

	it.each([
		["standard", 8 * HOUR],
		["acute", 30 * MINUTE],
	] as const)(
		"a pending %s card starts waiting once the app would show it",
		async (tier, gap) => {
			const user = await asNewUser();
			const cardId = await seedCard(user, {
				createdAt: BASE - 20 * MINUTE,
				readyAt: undefined,
				status: "pending",
				tier,
			});
			expect((await snapshotOf(user)).followUp).toMatchObject({
				cardId,
				waitingFrom: BASE - 20 * MINUTE + gap,
			});
		}
	);

	it.each([
		// 24 h + 3 d of nudges, then 14 d before the workflow expires it.
		["standard", 18 * DAY],
		// 45 min + 4 h of nudges, then 48 h.
		["acute", 52 * HOUR + 45 * MINUTE],
	] as const)(
		"a pending %s card stops waiting when its workflow would expire it",
		async (tier, lifetime) => {
			const user = await asNewUser();
			await seedCard(user, {
				createdAt: BASE - 20 * MINUTE,
				readyAt: undefined,
				status: "pending",
				tier,
			});
			expect((await snapshotOf(user)).followUp?.waitingUntil).toBe(
				BASE - 20 * MINUTE + lifetime
			);
		}
	);

	it.each(["resolved", "expired", "superseded"] as const)(
		"a %s card isn't waiting",
		async (status) => {
			const user = await asNewUser();
			await seedCard(user, { status, userResponse: "lighter" });
			expect((await snapshotOf(user)).followUp).toBeNull();
		}
	);

	it("a shown card past its 3-day wait isn't waiting", async () => {
		const user = await asNewUser();
		await seedCard(user, {
			firstShownAt: BASE - 4 * DAY,
			shownAt: BASE - 4 * DAY,
			status: "shown",
		});
		expect((await snapshotOf(user)).followUp).toBeNull();
	});

	// "dismissed" is what old builds still send when the card is closed.
	it.each(["lighter", "dismissed"] as const)(
		"resolving the card (%s) takes it off the widget",
		async (response) => {
			const user = await asNewUser();
			const cardId = await seedCard(user, { shownAt: BASE, status: "shown" });
			await user.t.mutation(api.followUps.resolveCard, { cardId, response });
			expect((await snapshotOf(user)).followUp).toBeNull();
		}
	);

	it("never shows another user's follow-up", async () => {
		const first = await asNewUser(1);
		const second = await asNewUser(2, first.root);
		const cardId = await seedCard(second);
		expect((await snapshotOf(first)).followUp).toBeNull();
		expect((await snapshotOf(second)).followUp?.cardId).toBe(cardId);
	});
});

const LETTER_TEXT =
	"You don't know me, but I hope today is a little softer than yesterday.";

/** A letter Xolace placed with `user`, holding their one unopened slot. */
async function placeLetter(
	user: SeededUser,
	{
		optIn = "yes",
		...fields
	}: Partial<Doc<"letters">> & { optIn?: "yes" | "no" } = {}
): Promise<Id<"letters">> {
	return await user.root.run(async (ctx) => {
		const letterId = await ctx.db.insert("letters", {
			checkedAt: BASE - DAY,
			createdAt: BASE - DAY,
			language: "en",
			receivedAt: BASE - HOUR,
			recipientProfileId: user.profileId,
			status: "received",
			text: LETTER_TEXT,
			...fields,
		});
		await ctx.db.insert("letter_profiles", {
			emotionalProfileId: user.profileId,
			lastReceivedAt: BASE - HOUR,
			optIn,
			pool: "out",
			tiebreak: 0.5,
			unopenedLetterId: letterId,
		});
		return letterId;
	});
}

describe("widgets.snapshot.get: an unopened letter (#954)", () => {
	it("has no letter for someone who never received one", async () => {
		const user = await asNewUser();
		expect((await snapshotOf(user)).letter).toBeNull();
	});

	it("an unopened received letter shows that it's there, never its words", async () => {
		const user = await asNewUser();
		const letterId = await placeLetter(user);
		const snapshot = await snapshotOf(user);
		expect(snapshot.letter).toEqual({ letterId });
		expect(JSON.stringify(snapshot)).not.toContain("softer than yesterday");
	});

	it("opening the letter takes it off the widget", async () => {
		const user = await asNewUser();
		const letterId = await placeLetter(user);
		await user.t.mutation(api.letters.received.open, { id: letterId });
		expect((await snapshotOf(user)).letter).toBeNull();
	});

	it.each<[string, Partial<Doc<"letters">>]>([
		["an opened letter", { openedAt: BASE - 30 * MINUTE }],
		["a reported letter", { reportedAt: BASE - 30 * MINUTE }],
		["a hidden letter", { hiddenAt: BASE - 30 * MINUTE }],
	])("%s still in the slot doesn't count", async (_, fields) => {
		const user = await asNewUser();
		await placeLetter(user, fields);
		expect((await snapshotOf(user)).letter).toBeNull();
	});

	it("says nothing once receiving is off, as the app does", async () => {
		const user = await asNewUser();
		await placeLetter(user, { optIn: "no" });
		expect((await snapshotOf(user)).letter).toBeNull();
	});

	it("never shows another user's letter", async () => {
		const first = await asNewUser(1);
		const second = await asNewUser(2, first.root);
		const letterId = await placeLetter(second);
		expect((await snapshotOf(first)).letter).toBeNull();
		expect((await snapshotOf(second)).letter).toEqual({ letterId });
	});
});

/** Badges earned live, one millisecond apart, in this order. */
const earn = (user: SeededUser, ...ids: AchievementId[]) =>
	user.root.run(async (ctx) => {
		let at = Date.now();
		for (const id of ids) {
			at += 1;
			await awardAchievement(ctx, user.profileId, id, at);
		}
	});

const NO_ART = { fallback: true, thumbhash: null, url: null };

describe("widgets.snapshot.get: a new achievement (#954)", () => {
	it("a new user's Joined badge is new until the app shows it", async () => {
		const user = await asNewUser();
		expect((await snapshotOf(user)).achievement).toEqual({
			achievementId: "joined",
			art: NO_ART,
			id: expect.any(String),
			title: "Joined Xolace",
		});
	});

	it("names the newest badge not yet seen", async () => {
		const user = await asNewUser();
		await earn(user, "first-session", "streak-3");
		expect((await snapshotOf(user)).achievement?.achievementId).toBe(
			"streak-3"
		);
	});

	it("a badge the app has shown doesn't count", async () => {
		const user = await asNewUser();
		await earn(user, "first-session");
		const ids = (await user.t.query(api.achievements.unlock.unseen, {})).map(
			(badge) => badge.id
		);
		await user.t.mutation(api.achievements.unlock.markSeen, { ids });
		expect((await snapshotOf(user)).achievement).toBeNull();
	});

	it("a badge that arrived quietly (backfilled) doesn't count", async () => {
		const user = await asNewUser();
		await user.root.run(async (ctx) => {
			const rows = await ctx.db
				.query("user_achievements")
				.withIndex("by_emotionalProfileId_and_earnedAt", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.collect();
			for (const row of rows) {
				await ctx.db.patch("user_achievements", row._id, {
					source: "backfill",
				});
			}
		});
		expect((await snapshotOf(user)).achievement).toBeNull();
	});

	it("never shows another user's badge", async () => {
		const first = await asNewUser(1);
		const second = await asNewUser(2, first.root);
		const firstIds = (
			await first.t.query(api.achievements.unlock.unseen, {})
		).map((badge) => badge.id);
		await first.t.mutation(api.achievements.unlock.markSeen, { ids: firstIds });
		await earn(second, "streak-3");
		expect((await snapshotOf(first)).achievement).toBeNull();
		expect((await snapshotOf(second)).achievement?.achievementId).toBe(
			"streak-3"
		);
	});
});

const giveFreezes = (user: SeededUser, streakFreezes: number) =>
	user.root.run((ctx) =>
		ctx.db.patch("emotional_profiles", user.profileId, { streakFreezes })
	);

describe("widgets.snapshot.get: a freeze covering today (#954)", () => {
	it("a freeze on hand keeps a streak today hasn't kept", async () => {
		const user = await asNewUser();
		await record(user, BASE - DAY);
		await giveFreezes(user, 1);
		expect((await snapshotOf(user)).streak.freezeCoversToday).toBe(true);
	});

	it("no freeze, no cover", async () => {
		const user = await asNewUser();
		await record(user, BASE - DAY);
		expect((await snapshotOf(user)).streak.freezeCoversToday).toBe(false);
	});

	it("a freeze never covers a streak that isn't going", async () => {
		const user = await asNewUser();
		await giveFreezes(user, 1);
		expect((await snapshotOf(user)).streak.freezeCoversToday).toBe(false);
	});

	it("a freeze already bridging yesterday can't cover today too", async () => {
		const user = await asNewUser();
		await record(user, BASE - 2 * DAY);
		await giveFreezes(user, 1);
		const { streak } = await snapshotOf(user);
		expect(streak.current).toBe(1);
		expect(streak.freezeCoversToday).toBe(false);

		await giveFreezes(user, 2);
		expect((await snapshotOf(user)).streak.freezeCoversToday).toBe(true);
	});
});

describe("widgets.snapshot.get: what a pinned widget shows (#956)", () => {
	it("has the spark balance and the newest badge earned, seen or not", async () => {
		const user = await asNewUser();
		await earn(user, "first-session");
		const ids = (await user.t.query(api.achievements.unlock.unseen, {})).map(
			(badge) => badge.id
		);
		await user.t.mutation(api.achievements.unlock.markSeen, { ids });
		await user.root.run((ctx) =>
			ctx.db.patch("emotional_profiles", user.profileId, { sparkBalance: 35 })
		);
		expect((await snapshotOf(user)).sparks).toEqual({
			balance: 35,
			latestBadge: { achievementId: "first-session", title: "First session" },
		});
	});
});

/** Today in `daily_quotes`, which keys a day by its UTC date. */
const TODAY = "2026-01-05";

const seedQuote = (
	user: SeededUser,
	type: "curated" | "session",
	text: string,
	date = TODAY
) =>
	user.root.run((ctx) =>
		ctx.db.insert("daily_quotes", {
			createdAt: Date.now(),
			date,
			emotionalProfileId: user.profileId,
			isPremium: type === "session",
			text,
			type,
		})
	);

describe("widgets.snapshot.get: today's quote (#956)", () => {
	it("has no quote before today's is picked", async () => {
		const user = await asNewUser();
		await seedQuote(user, "curated", "Yesterday's words.", "2026-01-04");
		expect((await snapshotOf(user)).quote).toEqual({
			curated: null,
			personal: null,
		});
	});

	it("has today's curated quote for everyone", async () => {
		const user = await asNewUser();
		await seedQuote(user, "curated", "Rest is part of the work.");
		expect((await snapshotOf(user)).quote.curated).toEqual({
			text: "Rest is part of the work.",
		});
	});

	it("never gives a free user their personal quote, even one already written", async () => {
		const user = await asNewUser();
		await seedQuote(user, "curated", "Rest is part of the work.");
		await seedQuote(user, "session", "You kept going on Tuesday.");
		const snapshot = await snapshotOf(user);
		expect(snapshot.plus).toBe(false);
		expect(snapshot.quote.personal).toBeNull();
		expect(JSON.stringify(snapshot)).not.toContain("Tuesday");
	});

	it("gives a Plus user their personal quote beside the curated one", async () => {
		stub.isPlus = true;
		const user = await asNewUser();
		await seedQuote(user, "curated", "Rest is part of the work.");
		await seedQuote(user, "session", "You kept going on Tuesday.");
		const snapshot = await snapshotOf(user);
		expect(snapshot.plus).toBe(true);
		expect(snapshot.quote).toEqual({
			curated: { text: "Rest is part of the work." },
			personal: { text: "You kept going on Tuesday." },
		});
	});

	it("never shows another user's quote", async () => {
		stub.isPlus = true;
		const first = await asNewUser(1);
		const second = await asNewUser(2, first.root);
		await seedQuote(second, "curated", "Second's curated.");
		await seedQuote(second, "session", "Second's own.");
		expect((await snapshotOf(first)).quote).toEqual({
			curated: null,
			personal: null,
		});
	});
});
