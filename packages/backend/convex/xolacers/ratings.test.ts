// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
	blockMessage,
	messageById,
	releaseMessage,
} from "../chat/core/delivery";
import { givePrivateCard, writeMessage } from "../chat/core/timeline";
import {
	drainRatingsGiven,
	drainRatingsReceived,
} from "../jobs/accountDeletionFinalize";
import { declare } from "../test/asking.helpers";
import { expectCode, openChat } from "../test/fixtures.helpers";
import type { SeededUser } from "../test/harness.helpers";

// The deletion job loads some of these before this file's own imports are ready.
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../chat/moderation/check", async (original) =>
	(await mocks()).chatCheckMock(
		original<typeof import("../chat/moderation/check")>
	)
);
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../lib/rateLimits", async () => (await mocks()).rateLimiterMock());
vi.mock("../posthog", async () => (await mocks()).posthogMock());
vi.mock("../presence", () => ({ presentProfileIds: async () => new Set() }));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock());

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 10, 12);
const { block, end, pickBackUp, rest } = api.xolacers.lifecycle;
const { asked, mine, rateNow } = api.xolacers.ratings;
const old = api.xolacerChat;

type Chat = Awaited<ReturnType<typeof openChat>>;
type Row = Doc<"xolacer_conversations">;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

/** `count` messages in the chat, the two in turn, and what becomes of each. */
const say = (
	{ conversationId, root, seeker, xolacer }: Chat,
	count: number,
	fate: "blocked" | "held" | "released" = "released"
) =>
	root.run(async (ctx) => {
		vi.advanceTimersByTime(1000);
		for (let n = 0; n < count; n++) {
			const { _id } = await writeMessage(ctx, {
				authorProfileId: (n % 2 ? xolacer : seeker).profileId,
				clientId: `${fate}-${Date.now()}-${n}`,
				conversationId,
				now: Date.now(),
				text: "Hi",
			});
			if (fate === "released") {
				await releaseMessage(ctx, _id, Date.now());
			} else if (fate === "blocked") {
				await blockMessage(ctx, _id, "threat");
			}
		}
	});

/** A chat with this much said in it, once Chat v1 has been on for an hour. */
async function talked(count = 15) {
	const chat = await openChat();
	await declare(chat.seeker);
	await chat.root.mutation(internal.chat.cutover.record, {});
	vi.advanceTimersByTime(HOUR);
	await say(chat, count);
	return chat;
}
const act = (
	{ t }: SeededUser,
	what: typeof block | typeof end | typeof pickBackUp | typeof rest,
	{ conversationId }: Chat
) => t.mutation(what, { conversationId });

const change = ({ requestId, root }: Chat, row: Partial<Row>) =>
	root.run((ctx) => ctx.db.patch("xolacer_conversations", requestId, row));

const ratingOf = ({ t }: SeededUser, { conversationId }: Chat) =>
	t.query(mine, { conversationId });
const rate = ({ conversationId, seeker }: Chat, rating: number) =>
	seeker.t.action(rateNow, { conversationId, rating });
const rateOnOldBuild = ({ requestId, seeker }: Chat, rating: number) =>
	seeker.t.mutation(old.rateConversation, {
		conversationId: requestId,
		rating,
	});
/** Said on Stream before: what an old build goes by. */
const onStream = { lastMessageAt: NOW + 1, messageCount: 15 };

/** What the Xolacer's public score is made of. */
const totals = ({ root, xolacer }: Chat) =>
	root.run(async (ctx) => {
		const them = await ctx.db
			.query("xolacer_profiles")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", xolacer.profileId)
			)
			.unique();
		return [them?.ratingCount ?? 0, them?.ratingSum ?? 0];
	});
const kept = async ({ root }: Chat) =>
	(await root.run((ctx) => ctx.db.query("conversation_ratings").collect())).map(
		({ rating }) => rating
	);

describe("who can rate a chat", () => {
	it("is its seeker, once 15 messages were let through", async () => {
		const chat = await talked(14);
		await say(chat, 5, "held");
		await say(chat, 5, "blocked");
		expect(await ratingOf(chat.seeker, chat)).toBeNull();
		await expectCode(() => rate(chat, 5), "not_rateable");
		await say(chat, 1);
		expect(await ratingOf(chat.seeker, chat)).toEqual({
			cardCame: false,
			rises: false,
		});
		await rate(chat, 4);
		expect(await ratingOf(chat.seeker, chat)).toEqual({
			cardCame: false,
			rating: 4,
			rises: false,
		});
	});

	it("isn't its Xolacer, who is told nothing of it", async () => {
		const chat = await talked();
		await rate(chat, 2);
		expect(await ratingOf(chat.xolacer, chat)).toBeNull();
		await expectCode(
			() =>
				chat.xolacer.t.action(rateNow, {
					conversationId: chat.conversationId,
					rating: 5,
				}),
			"not_rateable"
		);
		expect(await totals(chat)).toEqual([1, 2]);
	});

	it("counts what they said on Stream, but needs a message since the last yes", async () => {
		const chat = await talked(0);
		await change(chat, { lastMessageAt: NOW - HOUR, messageCount: 20 });
		expect(await ratingOf(chat.seeker, chat)).toBeNull();
		await say(chat, 1);
		expect(await ratingOf(chat.seeker, chat)).toEqual({
			cardCame: false,
			rises: false,
		});
		await change(chat, { messageCount: 13 });
		expect(await ratingOf(chat.seeker, chat)).toBeNull();
	});

	it("isn't a seeker who blocked the Xolacer, whoever else did", async () => {
		const chat = await talked();
		await rate(chat, 5);
		await act(chat.xolacer, block, chat);
		await act(chat.seeker, block, chat);
		expect(await ratingOf(chat.seeker, chat)).toBeNull();
		await expectCode(() => rate(chat, 1), "not_rateable");
		expect(await kept(chat)).toEqual([5]);
	});

	it("isn't anyone after a block that nobody recorded the maker of", async () => {
		const chat = await talked();
		await change(chat, { closedReason: "blocked", status: "closed" });
		expect(await ratingOf(chat.seeker, chat)).toBeNull();
	});

	it("takes 1 to 5, whole", async () => {
		const chat = await talked();
		for (const rating of [0, 6, 3.5, Number.NaN]) {
			await expect(rate(chat, rating)).rejects.toThrow("from 1 to 5");
		}
		expect(await kept(chat)).toEqual([]);
	});
});

describe("a second rating", () => {
	it("replaces the first, counted once", async () => {
		const chat = await talked();
		await rate(chat, 2);
		await rate(chat, 5);
		await rate(chat, 5);
		expect(await kept(chat)).toEqual([5]);
		expect(await totals(chat)).toEqual([1, 5]);
	});

	it("does so too when both arrive together, or one is from an old build", async () => {
		const chat = await talked();
		await change(chat, onStream);
		await Promise.all([rate(chat, 3), rateOnOldBuild(chat, 3)]);
		await rateOnOldBuild(chat, 1);
		expect(await ratingOf(chat.seeker, chat)).toMatchObject({ rating: 1 });
		await rate(chat, 4);
		expect(await kept(chat)).toEqual([4]);
		expect(await totals(chat)).toEqual([1, 4]);
	});
});

describe("a seeker the Xolacer blocked", () => {
	const forget = ({ root, seeker }: Chat) =>
		root.run((ctx) => drainRatingsGiven(ctx, seeker.profileId));

	it("rates as after an end, which never reaches the public score", async () => {
		const chat = await talked();
		// Somebody else gave them a 4.
		await chat.root.run(async (ctx) => {
			for (const { _id } of await ctx.db.query("xolacer_profiles").collect()) {
				await ctx.db.patch("xolacer_profiles", _id, {
					ratingCount: 1,
					ratingSum: 4,
				});
			}
		});
		await act(chat.xolacer, block, chat);
		const told = await ratingOf(chat.seeker, chat);
		const ended = await talked();
		await act(ended.xolacer, end, ended);
		expect(told).toEqual(await ratingOf(ended.seeker, ended));
		expect(told).toEqual({ cardCame: false, rises: true });

		for (const rating of [1, 2]) {
			await rate(chat, rating);
			expect(await ratingOf(chat.seeker, chat)).toMatchObject({ rating });
			expect(await kept(chat)).toEqual([rating]);
			expect(await totals(chat)).toEqual([1, 4]);
		}
		await forget(chat);
		expect(await kept(chat)).toEqual([]);
		expect(await totals(chat)).toEqual([1, 4]);
	});

	it("leaves in the score what they gave before it, and takes out just that", async () => {
		const chat = await talked();
		await rate(chat, 5);
		await act(chat.xolacer, block, chat);
		await rate(chat, 1);
		await rate(chat, 2);
		expect(await ratingOf(chat.seeker, chat)).toMatchObject({ rating: 2 });
		expect(await totals(chat)).toEqual([1, 5]);
		await forget(chat);
		expect(await totals(chat)).toEqual([0, 0]);
	});

	it("can't have an old build bring it into the score", async () => {
		const chat = await talked();
		await act(chat.xolacer, block, chat);
		await rate(chat, 1);
		// As one of a pair's two chats would stand after a block on Stream.
		await change(chat, { ...onStream, closedReason: undefined });
		await rateOnOldBuild(chat, 3);
		expect(await kept(chat)).toEqual([3]);
		expect(await totals(chat)).toEqual([0, 0]);
	});

	it("has it deleted with the Xolacer's account", async () => {
		const chat = await talked();
		await act(chat.xolacer, block, chat);
		await rate(chat, 1);
		await chat.root.run((ctx) =>
			drainRatingsReceived(ctx, chat.xolacer.profileId)
		);
		expect(await kept(chat)).toEqual([]);
	});
});

describe("the rating sheet rises by itself", () => {
	const rises = async (chat: Chat) =>
		(await ratingOf(chat.seeker, chat))?.rises;
	const seen = ({ conversationId, seeker }: Chat) =>
		seeker.t.mutation(asked, { conversationId });

	it.each([
		["rests", rest],
		["ends", end],
	])("the first time the chat %s, once for good", async (_, stop) => {
		const chat = await talked();
		expect(await rises(chat)).toBe(false);
		await act(chat.xolacer, stop, chat);
		expect(await rises(chat)).toBe(true);
		await seen(chat);
		expect(await rises(chat)).toBe(false);
	});

	it("not again when it is picked back up and ends", async () => {
		const chat = await talked();
		await act(chat.xolacer, rest, chat);
		await seen(chat);
		await act(chat.seeker, pickBackUp, chat);
		await act(chat.xolacer, end, chat);
		expect(await rises(chat)).toBe(false);
	});

	it("not for a chat they rated already, on whichever build", async () => {
		const chat = await talked();
		await change(chat, onStream);
		await rateOnOldBuild(chat, 4);
		await act(chat.xolacer, rest, chat);
		expect(await ratingOf(chat.seeker, chat)).toEqual({
			cardCame: false,
			rating: 4,
			rises: false,
		});
	});

	it("not for one that rested before Chat v1 went on", async () => {
		const chat = await openChat();
		await say(chat, 15);
		await act(chat.xolacer, rest, chat);
		expect(await rises(chat)).toBe(false);
		vi.advanceTimersByTime(HOUR);
		await chat.root.mutation(internal.chat.cutover.record, {});
		expect(await rises(chat)).toBe(false);
	});

	/** A crisis card for the seeker, under the first message. */
	const giveCard = ({ root, seeker }: Chat) =>
		root.run(async (ctx) => {
			const item = await ctx.db
				.query("chat_items")
				.filter((q) => q.eq(q.field("type"), "message"))
				.first();
			const beside = item && (await messageById(ctx, item._id));
			if (!beside) {
				throw new Error("Nothing to put the card beside");
			}
			await givePrivateCard(ctx, {
				beside,
				card: { kind: "crisis_resources", resources: [] },
				fallbackText: "A card",
				now: Date.now(),
				to: seeker.profileId,
			});
		});

	it("not within a day of a crisis card in the chat, and then it does", async () => {
		const chat = await talked();
		await giveCard(chat);
		await act(chat.xolacer, rest, chat);
		vi.advanceTimersByTime(23 * HOUR);
		expect(await ratingOf(chat.seeker, chat)).toEqual({
			cardCame: true,
			rises: false,
		});
		vi.advanceTimersByTime(2 * HOUR);
		expect(await ratingOf(chat.seeker, chat)).toEqual({
			cardCame: false,
			rises: true,
		});
	});

	it("and is told of a card that comes once it has risen, so that it closes", async () => {
		const chat = await talked();
		await act(chat.xolacer, end, chat);
		await seen(chat);
		expect((await ratingOf(chat.seeker, chat))?.cardCame).toBe(false);
		await giveCard(chat);
		expect((await ratingOf(chat.seeker, chat))?.cardCame).toBe(true);
	});

	it("is the seeker's own to have seen", async () => {
		const chat = await talked();
		await act(chat.xolacer, rest, chat);
		await chat.xolacer.t.mutation(asked, {
			conversationId: chat.conversationId,
		});
		expect(await rises(chat)).toBe(true);
	});
});

it("asks nothing of a rating while Chat v1 is off", async () => {
	const chat = await talked();
	vi.stubEnv("CHAT_V1_LIVE", "false");
	for (const call of [
		() => ratingOf(chat.seeker, chat),
		() => rate(chat, 5),
		() =>
			chat.seeker.t.mutation(asked, { conversationId: chat.conversationId }),
	]) {
		await expectCode(call, "not_live");
	}
});
