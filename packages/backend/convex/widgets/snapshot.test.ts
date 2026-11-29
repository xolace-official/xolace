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
 */
import type { WorkflowId } from "@convex-dev/workflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { ActivityActionType } from "../streaks/activityLog";
import { expectCode, seedSession } from "../test/fixtures.helpers";
import {
	asNewUser,
	asUnauthed,
	type SeededUser,
} from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Monday 5 January 2026, noon UTC. */
const BASE = Date.UTC(2026, 0, 5, 12);

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(BASE);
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
			followUp: null,
			streak: {
				current: 0,
				daysShowedUp: 0,
				showedUpToday: false,
				timezone: "UTC",
			},
		});
	});

	it("showing up today lights the streak and counts today", async () => {
		const user = await asNewUser();
		await record(user, BASE - DAY);
		await record(user, BASE - HOUR);
		expect((await snapshotOf(user)).streak).toEqual({
			current: 2,
			daysShowedUp: 2,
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
		expect(snapshot.followUp).toEqual({ cardId, waitingFrom: BASE - HOUR });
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
