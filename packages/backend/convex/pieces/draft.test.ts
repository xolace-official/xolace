// @vitest-environment edge-runtime
/**
 * Draft for me (#1000), through `pieces.draft.description` and
 * `pieces.draft.lyrics`, with the model calls and the words check mocked.
 * Failure modes: a draft holds credits or leaves a piece or a row behind; a
 * model failure loses the maker's words instead of keeping them; lyrics are
 * drafted from words that read as a crisis or that the safeguard rejects,
 * or before the description is checked; a crisis raises no escalation, or
 * one carrying the words; words turned away while drafting are left out of
 * staff's refusal counts; drafting runs past the day's limit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { PieceWordsCheck } from "../ai/pieces/check";
import { cancelWelcome } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { refusalsOn, utcDayOf } from "./refusals";

const check = vi.hoisted(() => ({
	result: { kind: "pass" } as PieceWordsCheck,
	seen: [] as string[][],
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: async (parts: string[]) => {
		check.seen.push(parts);
		return check.result;
	},
}));

const model = vi.hoisted(() => ({
	asked: [] as unknown[],
	reply: "drafted words" as string | null,
}));
vi.mock("../ai/pieces/drafting", () => ({
	draftDescription: async (ask: unknown) => {
		model.asked.push(ask);
		return model.reply;
	},
	draftLyrics: async (ask: unknown) => {
		model.asked.push(ask);
		return model.reply;
	},
}));

const limit = vi.hoisted(() => ({ ok: true }));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(() => limit),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => false));

// Wednesday 2026-10-21, noon UTC (test users have no timezone → UTC).
const MID_OCT = Date.UTC(2026, 9, 21, 12);
/** A free user's monthly allotment. */
const FREE = 300;
const DESCRIPTION = "warm acoustic guitar, gentle and hopeful";
const CRISIS: PieceWordsCheck = {
	kind: "crisis",
	peak: {
		level: "crisis",
		triggerConfidence: 0.95,
		triggerEvidence: "Moderation: self-harm/intent flagged (score: 0.95).",
		triggerType: "explicit_crisis_language",
	},
};

beforeEach(() => {
	check.result = { kind: "pass" };
	check.seen = [];
	model.asked = [];
	model.reply = "drafted words";
	limit.ok = true;
	vi.useFakeTimers();
	vi.setSystemTime(MID_OCT);
});

afterEach(() => {
	vi.useRealTimers();
});

async function maker() {
	const user = await asNewUser(1);
	await cancelWelcome(user.root);
	return user;
}

const total = async (user: SeededUser) =>
	(await user.t.query(api.credits.balance.mine, { now: Date.now() })).total;

const nothingKept = async (user: SeededUser) => {
	expect(await total(user)).toBe(FREE);
	expect(await user.t.query(api.pieces.pieces.thread, {})).toEqual([]);
	expect(await user.root.run((ctx) => ctx.db.query("pieces").take(1))).toEqual(
		[]
	);
};

const escalationsOf = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("escalation_events")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);

const refusals = (user: SeededUser) =>
	user.root.run((ctx) => refusalsOn(ctx, utcDayOf(Date.now())));

describe("Draft for me: a description (#1000)", () => {
	it("hands back a draft, for free, keeping nothing", async () => {
		const user = await maker();
		model.reply = "Gentle acoustic guitar, hopeful but unhurried.";
		expect(
			await user.t.action(api.pieces.draft.description, {
				description: `  ${DESCRIPTION}  `,
			})
		).toEqual({
			outcome: "drafted",
			text: "Gentle acoustic guitar, hopeful but unhurried.",
		});
		expect(model.asked).toEqual([{ description: DESCRIPTION }]);
		await nothingKept(user);
	});

	it("drafts one from nothing when the maker has no words yet", async () => {
		const user = await maker();
		expect(
			await user.t.action(api.pieces.draft.description, { description: "" })
		).toMatchObject({ outcome: "drafted" });
		expect(model.asked).toEqual([{ description: "" }]);
	});

	it("keeps the maker's words when the model fails", async () => {
		const user = await maker();
		model.reply = null;
		expect(
			await user.t.action(api.pieces.draft.description, {
				description: DESCRIPTION,
			})
		).toEqual({ outcome: "kept" });
		await nothingKept(user);
	});

	it("stops at the day's limit without calling the model", async () => {
		const user = await maker();
		limit.ok = false;
		expect(
			await user.t.action(api.pieces.draft.description, {
				description: DESCRIPTION,
			})
		).toEqual({ outcome: "spent" });
		expect(model.asked).toEqual([]);
	});
});

describe("Draft for me: lyrics (#1000)", () => {
	const draftLyrics = (user: SeededUser, lyrics?: string) =>
		user.t.action(api.pieces.draft.lyrics, {
			description: DESCRIPTION,
			lengthS: 120,
			lyrics,
		});

	it("checks the description, then hands back lyrics, keeping nothing", async () => {
		const user = await maker();
		model.reply = "Morning finds the window first";
		expect(await draftLyrics(user)).toEqual({
			outcome: "drafted",
			text: "Morning finds the window first",
		});
		expect(check.seen).toEqual([[DESCRIPTION]]);
		expect(model.asked).toEqual([{ description: DESCRIPTION, lengthS: 120 }]);
		await nothingKept(user);
	});

	it("checks the maker's own lines with the description, and builds on them", async () => {
		const user = await maker();
		await draftLyrics(user, " Light comes in before I do \n");
		expect(check.seen).toEqual([[DESCRIPTION, "Light comes in before I do"]]);
		expect(model.asked).toEqual([
			{
				description: DESCRIPTION,
				lengthS: 120,
				lyrics: "Light comes in before I do",
			},
		]);
	});

	it("drafts nothing from words that read as a crisis, and raises one escalation, never the words", async () => {
		const user = await maker();
		check.result = CRISIS;
		expect(await draftLyrics(user)).toEqual({ outcome: "crisis" });
		expect(model.asked).toEqual([]);
		const [event, ...more] = await escalationsOf(user);
		expect(more).toEqual([]);
		expect(event).toMatchObject({
			actionTaken: "crisis_line_presented",
			source: "piece",
			triggerType: "explicit_crisis_language",
		});
		expect(JSON.stringify(event)).not.toContain("guitar");
		expect(await refusals(user)).toEqual({ crisis: 1 });
		await nothingKept(user);
	});

	it("drafts nothing from words the safeguard rejects", async () => {
		const user = await maker();
		check.result = { kind: "content" };
		expect(await draftLyrics(user)).toEqual({ outcome: "refused" });
		expect(model.asked).toEqual([]);
		expect(await escalationsOf(user)).toEqual([]);
		expect(await refusals(user)).toEqual({ content: 1 });
	});

	it("keeps the maker's words when the check can't run or the model fails", async () => {
		const user = await maker();
		check.result = { kind: "unavailable" };
		expect(await draftLyrics(user)).toEqual({ outcome: "kept" });
		expect(model.asked).toEqual([]);
		expect(await refusals(user)).toEqual({ unavailable: 1 });
		check.result = { kind: "pass" };
		model.reply = null;
		expect(await draftLyrics(user)).toEqual({ outcome: "kept" });
		await nothingKept(user);
	});

	it("needs a description to draft from", async () => {
		const user = await maker();
		expect(
			await user.t.action(api.pieces.draft.lyrics, {
				description: "  ",
				lengthS: 60,
			})
		).toEqual({ outcome: "kept" });
		expect(check.seen).toEqual([]);
	});

	it("stops at the day's limit before any check", async () => {
		const user = await maker();
		limit.ok = false;
		expect(await draftLyrics(user)).toEqual({ outcome: "spent" });
		expect(check.seen).toEqual([]);
		expect(model.asked).toEqual([]);
	});
});
