// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { asNewUser, type SeededUser } from "./harness.helpers";
import { aggregatesMock, ragMock, rateLimiterMock } from "./mocks.helpers";
import { must } from "./must.helpers";

const stub = vi.hoisted(() => ({ flagged: false, unavailable: false }));
const ragDeletes = vi.hoisted(() => [] as string[]);

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../rag", () => ragMock({}, ragDeletes));
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../ai/providers/moderation", async (orig) => {
	const actual = await orig<typeof import("../ai/providers/moderation")>();
	return {
		...actual,
		moderateInput: async () =>
			stub.unavailable
				? actual.MODERATION_UNAVAILABLE
				: {
						categories: {
							...actual.EMPTY_CATEGORIES,
							"self-harm": stub.flagged,
						},
						categoryScores: {},
						flagged: stub.flagged,
					},
	};
});

async function seedQuote(user: SeededUser) {
	return await user.root.run(async (ctx) =>
		ctx.db.insert("daily_quotes", {
			createdAt: Date.now(),
			date: "2026-01-01",
			emotionalProfileId: user.profileId,
			isPremium: false,
			text: "the quote",
			type: "curated" as const,
		})
	);
}

const readQuote = (
	user: SeededUser,
	quoteId: Awaited<ReturnType<typeof seedQuote>>
) => user.root.run(async (ctx) => ctx.db.get("daily_quotes", quoteId));

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
	stub.flagged = false;
	stub.unavailable = false;
	ragDeletes.length = 0;
});

afterEach(() => {
	vi.useRealTimers();
});

describe("replying to a quote", () => {
	it("stores the reply, trims it, and records that moderation ran", async () => {
		const user = await asNewUser();
		const quoteId = await seedQuote(user);

		const result = await user.t.action(api.dailyQuotes.reply, {
			quoteId,
			text: "  it is the tiredness, not the calm  ",
		});

		expect(result).toEqual({ flagged: false });
		const quote = await readQuote(user, quoteId);
		expect(quote?.reply).toBe("it is the tiredness, not the calm");
		expect(quote?.repliedAt).toBeTypeOf("number");
		expect(quote?.replyModeration?.flagged).toBe(false);
	});

	it("will not write to another user's quote", async () => {
		const owner = await asNewUser();
		const other = await asNewUser(2, owner.root);
		const quoteId = await seedQuote(owner);

		await expect(
			other.t.action(api.dailyQuotes.reply, { quoteId, text: "not mine" })
		).rejects.toThrow();
		expect((await readQuote(owner, quoteId))?.reply).toBeUndefined();
	});

	it("stores a flagged reply and opens no escalation event", async () => {
		stub.flagged = true;
		const user = await asNewUser();
		const quoteId = await seedQuote(user);

		const result = await user.t.action(api.dailyQuotes.reply, {
			quoteId,
			text: "i do not want to be here",
		});

		expect(result).toEqual({ flagged: true });
		const quote = await readQuote(user, quoteId);
		expect(quote?.reply).toBe("i do not want to be here");
		expect(quote?.replyModeration?.flagged).toBe(true);
		expect(quote?.replyModeration?.categories).toContain("self-harm");

		const escalations = await user.root.run(async (ctx) =>
			ctx.db.query("escalation_events").collect()
		);
		expect(escalations).toEqual([]);
	});
});

describe("reply parity with the erasure loops", () => {
	it("goes with the row on a data wipe", async () => {
		const user = await asNewUser();
		const quoteId = await seedQuote(user);
		await user.t.action(api.dailyQuotes.reply, { quoteId, text: "mine" });

		await user.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: user.profileId,
		});

		expect(await readQuote(user, quoteId)).toBeNull();
		expect(ragDeletes).toContain(`reply:${quoteId}`);
	});

	it("goes with the row on account deletion", async () => {
		const user = await asNewUser();
		const quoteId = await seedQuote(user);
		await user.t.action(api.dailyQuotes.reply, { quoteId, text: "mine" });

		const { drainQuotes } = await import("../jobs/accountDeletionSteps");
		await user.root.run(async (ctx) => drainQuotes(ctx, user.profileId));

		expect(await readQuote(user, quoteId)).toBeNull();
		expect(ragDeletes).toContain(`reply:${quoteId}`);
	});
});

describe("loadRecentReplies (#314)", () => {
	it("reads replies inside the window, skips flagged ones and quotes never replied to", async () => {
		const user = await asNewUser();
		const now = new Date("2026-01-08T00:00:00Z").getTime();
		const day = 24 * 60 * 60 * 1000;

		const seedReplied = async (
			date: string,
			reply: string | undefined,
			repliedAt?: number,
			flagged = false
		) =>
			user.root.run(async (ctx) =>
				ctx.db.insert("daily_quotes", {
					createdAt: now,
					date,
					emotionalProfileId: user.profileId,
					isPremium: false,
					text: "the quote",
					type: "curated" as const,
					...(reply === undefined
						? {}
						: {
								repliedAt,
								reply,
								replyModeration: {
									categories: [],
									checkedAt: must(repliedAt, "repliedAt for a reply"),
									flagged,
								},
							}),
				})
			);

		await seedReplied("2026-01-07", "yesterday", now - day);
		await seedReplied("2026-01-06", "flagged one", now - 2 * day, true);
		await seedReplied("2026-01-05", "three days back", now - 3 * day);
		await seedReplied("2026-01-04", undefined);
		await seedReplied("2025-12-20", "long ago", now - 19 * day);

		const replies = await user.root.query(
			internal.ai.quotesDistiller.loadRecentReplies,
			{
				emotionalProfileId: user.profileId,
				referenceDate: now,
			}
		);

		expect(replies.map((r) => r.text)).toEqual([
			"yesterday",
			"three days back",
		]);
	});

	it("keeps a reply written while moderation was down, but withholds it from the prompt", async () => {
		stub.unavailable = true;
		const user = await asNewUser();
		const quoteId = await user.root.run(async (ctx) =>
			ctx.db.insert("daily_quotes", {
				createdAt: Date.now(),
				date: new Date().toISOString().slice(0, 10),
				emotionalProfileId: user.profileId,
				isPremium: false,
				text: "the quote",
				type: "curated" as const,
			})
		);

		await user.t.action(api.dailyQuotes.reply, {
			quoteId,
			text: "unchecked words",
		});

		const quote = must(await readQuote(user, quoteId), "the quote");
		expect(quote.reply).toBe("unchecked words");
		expect(quote.replyModeration?.unavailable).toBe(true);

		const replies = await user.root.query(
			internal.ai.quotesDistiller.loadRecentReplies,
			{
				emotionalProfileId: user.profileId,
				referenceDate: must(quote.repliedAt, "the quote's repliedAt"),
			}
		);
		expect(replies).toEqual([]);
	});
});
