// @vitest-environment edge-runtime
import type { WorkflowId } from "@convex-dev/workflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { EVENT_AFTER_CARD_TEXT } from "../followUps/anchors";
import type { ActivityActionType } from "../streaks/activityLog";
import { expectCode, seedSession } from "../test/fixtures.helpers";
import {
	asNewUser,
	asUnauthed,
	type SeededUser,
} from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";

const WORK = /work/i;

vi.mock("../lib/aggregates", () => aggregatesMock());
const stub = vi.hoisted(() => ({ isPlus: false }));

vi.mock("../revenuecat", () => revenuecatMock(() => stub.isPlus));

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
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

describe("widgets.snapshot.get (#952)", () => {
	it("refuses a caller who isn't signed in", async () => {
		await expectCode(
			() => asUnauthed().query(api.widgets.snapshot.get, {}),
			"not_authenticated"
		);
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
	it("an event's card says it is behind them only while memory holds the event", async () => {
		const user = await asNewUser();
		const date = "2026-01-04";
		const cardId = await seedCard(user, {
			anchorDate: date,
			anchorKind: "event",
			anchorQuestion: "Sunday's interview is close. How are you feeling?",
			anchorQuestionAfter: "How did the interview go?",
		});
		const card = await user.root.run((ctx) =>
			ctx.db.get("follow_up_cards", cardId)
		);
		const itemId = await user.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: BASE - 2 * DAY,
				emotionalProfileId: user.profileId,
				event: { date, name: "your interview" },
				importance: 0.8,
				lastSeenAt: BASE - 2 * DAY,
				latest: true,
				origin: "stated",
				quote: "my interview is Sunday",
				sessionId: card?.sessionId,
				sightings: 1,
				source: { kind: "session" },
				status: "suggested",
				text: "They have a job interview on Sunday.",
				type: "upcoming_event",
				version: 1,
			})
		);
		await user.root.run((ctx) =>
			ctx.db.patch("follow_up_cards", cardId, { anchorItemId: itemId })
		);
		expect((await snapshotOf(user)).followUp?.cardText).toBe(
			EVENT_AFTER_CARD_TEXT
		);

		await user.root.run((ctx) => ctx.db.delete("memory_items", itemId));
		expect((await snapshotOf(user)).followUp?.cardText).toBe(CARD_TEXT);
	});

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
		expect(JSON.stringify(snapshot)).not.toMatch(WORK);
	});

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
	it("an unopened received letter shows that it's there, never its words", async () => {
		const user = await asNewUser();
		const letterId = await placeLetter(user);
		const snapshot = await snapshotOf(user);
		expect(snapshot.letter).toEqual({ letterId });
		expect(JSON.stringify(snapshot)).not.toContain("softer than yesterday");
	});

	it.each<[string, Partial<Doc<"letters">>]>([
		["a reported letter", { reportedAt: BASE - 30 * MINUTE }],
		["a hidden letter", { hiddenAt: BASE - 30 * MINUTE }],
	])("%s still in the slot doesn't count", async (_, fields) => {
		const user = await asNewUser();
		await placeLetter(user, fields);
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
	it("never gives a free user their personal quote, even one already written", async () => {
		const user = await asNewUser();
		await seedQuote(user, "curated", "Rest is part of the work.");
		await seedQuote(user, "session", "You kept going on Tuesday.");
		const snapshot = await snapshotOf(user);
		expect(snapshot.plus).toBe(false);
		expect(snapshot.quote.personal).toBeNull();
		expect(JSON.stringify(snapshot)).not.toContain("Tuesday");
	});
});
