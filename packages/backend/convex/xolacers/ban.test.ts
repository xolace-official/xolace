// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { declare, seedWith, stopped, strangers } from "../test/asking.helpers";
import {
	allScheduledCalls,
	blockOnStream,
	expectCode,
	openChat,
} from "../test/fixtures.helpers";
import type { SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	chatCheckMock,
	posthogMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";

vi.mock("../chat/moderation/check", (original) =>
	chatCheckMock(original<typeof import("../chat/moderation/check")>)
);
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../presence", () => ({ presentProfileIds: async () => new Set() }));
vi.mock("../revenuecat", () => revenuecatMock());

/** What a ban takes from the one banned, and what the others are told (plan §5.5). */

type Chat = Awaited<ReturnType<typeof openChat>>;
type Pair = Awaited<ReturnType<typeof strangers>>;
type Side = "seeker" | "xolacer";
const SIDES = ["seeker", "xolacer"] as const;
const otherOf = { seeker: "xolacer", xolacer: "seeker" } as const;
const NOW = Date.UTC(2026, 11, 28, 12);
const DAY = 86_400_000;
const SANCTION = /ban|restrict/i;
const { end, rest } = api.xolacers.lifecycle;
const { accept, requestNow, requests } = api.xolacers.requests;

beforeEach(() => {
	vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

const endAll = ({ profileId, root }: SeededUser) =>
	root.mutation(internal.xolacers.ban.endForBan, { profileId });
async function ban(who: SeededUser) {
	await stopped(who);
	await endAll(who);
}
const rowsIn = ({ root }: Pick<Chat, "root">) =>
	root.run((ctx) => ctx.db.query("xolacer_conversations").collect());
const live = async (chat: Pick<Chat, "root">) =>
	(await rowsIn(chat)).filter(({ status }) => status !== "closed").length;
const ask = ({ seeker, xolacer }: Pair) =>
	seeker.t.action(requestNow, { xolacerProfileId: xolacer.profileId });
const pushes = async ({ root }: Pick<Chat, "root">) =>
	(await allScheduledCalls(root))
		.filter(({ name }) => name.endsWith("chatNotifications:send"))
		.map(({ args }) => args.type);

describe.each(SIDES)("a ban of the %s", (side: Side) => {
	it("ends the chat for the other as an End does, and says no more", async () => {
		const told = async (over: (chat: Chat) => Promise<unknown>) => {
			vi.setSystemTime(NOW);
			const chat = await openChat();
			await declare(chat.seeker);
			const other = chat[otherOf[side]];
			await chat.seeker.t.mutation(api.chat.messages.send, {
				clientId: "c",
				conversationId: chat.conversationId,
				text: "Hi",
			});
			await over(chat);
			const on = { conversationId: chat.conversationId };
			const answers = {
				badge: await other.t.query(api.chat.reads.badge, {}),
				inbox: await other.t.query(api.chat.reads.inbox, {}),
				items: await other.t.query(api.chat.reads.items, {
					...on,
					paginationOpts: { cursor: null, numItems: 50 },
				}),
				rating: await other.t.query(api.xolacers.ratings.mine, on),
				requests: await other.t.query(requests, {}),
				status: await other.t.query(api.chat.reads.status, {}),
				thread: await other.t.query(api.chat.reads.thread, on),
			};
			return JSON.parse(
				JSON.stringify(answers, (name, value) =>
					["conversationId", "itemId", "revision"].includes(name)
						? undefined
						: value
				)
			);
		};
		const banned = await told((chat) => ban(chat[side]));
		// An End names who did it, which nobody is told of a ban.
		const ended = await told((chat) =>
			chat.xolacer.t.mutation(end, { conversationId: chat.conversationId })
		);
		const unnamed = (answer: unknown) =>
			JSON.parse(
				JSON.stringify(answer, (name, value) =>
					name === "by" || name === "mine" || name === "fallbackText"
						? undefined
						: value
				)
			);
		expect(unnamed(banned)).toEqual(unnamed(ended));
		expect(JSON.stringify(banned)).not.toMatch(SANCTION);
	});

	it("ends one that rested, and freezes the channel an old build could write in", async () => {
		const chat = await openChat();
		await chat.xolacer.t.mutation(rest, {
			conversationId: chat.conversationId,
		});
		await chat.root.run(async (ctx) => {
			const [row] = await ctx.db.query("xolacer_conversations").collect();
			await ctx.db.patch("xolacer_conversations", row._id, {
				streamChannelId: "old",
			});
		});
		await ban(chat[side]);
		expect(await live(chat)).toBe(0);
		expect(
			await chat.root.run((ctx) =>
				ctx.db.get("chat_conversations", chat.conversationId)
			)
		).toMatchObject({ status: "closed" });
		expect(
			(await allScheduledCalls(chat.root)).filter(({ name }) =>
				name.endsWith("xolacerChat:freezeBlocked")
			)
		).toMatchObject([{ args: { channelId: "old" } }]);
	});

	it("ends every chat they have, a batch at a time, and a run too many does nothing", async () => {
		const pair = await strangers();
		const who = pair[side];
		const field = side === "seeker" ? "userProfileId" : "xolacerProfileId";
		await seedWith(who, field, 30, {});
		await seedWith(who, field, 5, { status: "resting" });
		await seedWith(who, field, 1, {
			closedReason: "declined",
			status: "closed",
		});
		await stopped(who);
		await endAll(who);
		expect(await live(pair)).toBe(10);
		const again = async () =>
			(await allScheduledCalls(pair.root)).filter(({ name }) =>
				name.endsWith("ban:endForBan")
			).length;
		expect(await again()).toBe(1);
		await endAll(who);
		await endAll(who);
		expect(await live(pair)).toBe(0);
		expect(await again()).toBe(1);
		const reasons = (await rowsIn(pair)).map(
			({ closedReason }) => closedReason
		);
		expect(reasons.filter((one) => one === "xolacer_left")).toHaveLength(35);
		expect(reasons).toContain("declined");
	});

	it("ends nothing once it was lifted", async () => {
		const chat = await openChat();
		await endAll(chat[side]);
		expect(await live(chat)).toBe(1);
	});

	it("doesn't say again that a chat ended, which a block on Stream had ended", async () => {
		const chat = await openChat();
		await blockOnStream(chat);
		await ban(chat[side]);
		const events = await chat.root.run((ctx) =>
			ctx.db.query("chat_items").collect()
		);
		expect(events.filter(({ event }) => event?.kind === "ended")).toEqual([]);
	});
});

describe("a request that waits", () => {
	it("for someone banned gets the answer any no gives, or that it ran out", async () => {
		const pair = await strangers();
		await ask(pair);
		await ban(pair.xolacer);
		expect(await live(pair)).toBe(0);
		expect(await pushes(pair)).toContain("chat_declined");
		expect((await pair.seeker.t.query(requests, {})).answered).toMatchObject([
			{ answer: "declined" },
		]);

		const late = await strangers();
		await ask(late);
		vi.setSystemTime(NOW + 3 * DAY);
		await ban(late.xolacer);
		expect((await late.seeker.t.query(requests, {})).answered).toMatchObject([
			{ answer: "expired" },
		]);
	});

	it("from someone banned leaves the Xolacer's list, and nobody is told", async () => {
		const pair = await strangers();
		await ask(pair);
		const before = await pushes(pair);
		expect((await pair.xolacer.t.query(requests, {})).incoming).toHaveLength(1);
		await ban(pair.seeker);
		expect((await pair.xolacer.t.query(requests, {})).incoming).toEqual([]);
		expect(await live(pair)).toBe(0);
		expect(await pushes(pair)).toEqual(before);
	});

	it("to open a resting chat again ends with the chat", async () => {
		const pair = await strangers();
		const requestId = await ask(pair);
		const conversationId = await pair.xolacer.t.mutation(accept, { requestId });
		await pair.xolacer.t.mutation(rest, { conversationId });
		await ask(pair);
		await ban(pair.xolacer);
		expect(await rowsIn(pair)).toMatchObject([
			{ status: "closed", unseenAnswer: "declined" },
		]);
	});
});

describe("a chat that Xolace locked", () => {
	const locked = async (root: Pair["root"]) =>
		root.run(async (ctx) => {
			const [row] = (await ctx.db
				.query("chat_conversations")
				.collect()) as Doc<"chat_conversations">[];
			await ctx.db.patch("chat_conversations", row._id, { lock: { at: 0 } });
		});
	const rested = async () => {
		const pair = await strangers();
		const conversationId = await pair.xolacer.t.mutation(accept, {
			requestId: await ask(pair),
		});
		await pair.xolacer.t.mutation(rest, { conversationId });
		return pair;
	};

	it("isn't asked for again, nor opened by a yes", async () => {
		const asked = await rested();
		await locked(asked.root);
		await expectCode(() => ask(asked), "locked");

		const waiting = await rested();
		const requestId = await ask(waiting);
		await locked(waiting.root);
		await expectCode(
			() => waiting.xolacer.t.mutation(accept, { requestId }),
			"locked"
		);
	});
});
