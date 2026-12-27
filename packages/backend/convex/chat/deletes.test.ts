// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { expectCode, openChat } from "../test/fixtures.helpers";
import type { SeededUser } from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";
import { fakeOpenai, NEVER, openai } from "./moderation/openai.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());

const NOW = Date.UTC(2026, 11, 25, 12);
const DAY_MS = 24 * 60 * 60_000;
type Chat = Awaited<ReturnType<typeof openChat>>;

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

let keys = 0;
const send = async (
	who: SeededUser,
	{ conversationId }: Chat,
	text: string,
	more: { quoteOf?: Id<"chat_items">; replaces?: Id<"chat_items"> } = {}
) => {
	keys += 1;
	const { itemId } = await who.t.mutation(api.chat.messages.send, {
		clientId: `key-${keys}`,
		conversationId,
		text,
		...more,
	});
	return itemId;
};

/** Sent, and checked. */
const say = async (...message: Parameters<typeof send>) => {
	const itemId = await send(...message);
	await pass(NEVER);
	return itemId;
};

const remove = (
	who: SeededUser,
	{ conversationId }: Chat,
	itemId: Id<"chat_items">
) => who.t.mutation(api.chat.messages.remove, { conversationId, itemId });

const pageFor = async (who: SeededUser, { conversationId }: Chat) =>
	(
		await who.t.query(api.chat.reads.items, {
			conversationId,
			paginationOpts: { cursor: null, numItems: 50 },
		})
	).page;

const itemFor = async (who: SeededUser, chat: Chat, itemId: Id<"chat_items">) =>
	(await pageFor(who, chat)).find((item) => item.itemId === itemId);

const rowFor = async (who: SeededUser) =>
	(await who.t.query(api.chat.reads.inbox, {}))[0];

const heldIn = async ({ root }: Chat) =>
	(await root.run((ctx) => ctx.db.query("chat_removed_text").collect())).map(
		({ itemId, parts, purgeAfter, reason, removedAt }) => ({
			heldFor: purgeAfter - removedAt,
			itemId,
			reason,
			text: parts[0]?.text,
		})
	);

/** All that the other person's phone asks for in this chat. */
const noticedBy = async (who: SeededUser, chat: Chat) => ({
	badge: await who.t.query(api.chat.reads.badge, {}),
	conversation: await chat.root.run((ctx) =>
		ctx.db.get("chat_conversations", chat.conversationId)
	),
	inbox: await rowFor(who),
	items: await pageFor(who, chat),
});

beforeEach(() => {
	vi.useFakeTimers({ now: NOW });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	fakeOpenai();
	return () => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		vi.useRealTimers();
	};
});

describe("deleting a message for everyone", () => {
	it("leaves a tombstone for both, and holds its words for 30 days where no client reads", async () => {
		const chat = await openChat();
		const { conversationId, seeker, xolacer } = chat;
		const itemId = await say(seeker, chat, "My secret");
		await xolacer.t.mutation(api.chat.messages.react, {
			conversationId,
			emoji: "❤️",
			itemId,
		});
		const before = await rowFor(xolacer);
		expect(before).toMatchObject({ unread: 1 });

		await pass(40 * DAY_MS);
		await remove(seeker, chat, itemId);

		for (const who of [seeker, xolacer]) {
			const item = await itemFor(who, chat, itemId);
			expect(item).toMatchObject({
				fallbackText: "This message was deleted",
				parts: [],
				removed: "deleted",
			});
			expect(item).not.toHaveProperty("reactions");
			expect((await rowFor(who))?.lastItem).toMatchObject({
				removed: "deleted",
			});
			expect(JSON.stringify(await noticedBy(who, chat))).not.toContain(
				"My secret"
			);
		}
		const after = await rowFor(xolacer);
		expect(after).toMatchObject({
			lastItemAt: before?.lastItemAt,
			unread: 0,
		});
		expect(after?.revision).toBeGreaterThan(before?.revision ?? 0);
		expect(await heldIn(chat)).toEqual([
			{
				heldFor: 30 * DAY_MS,
				itemId,
				reason: "deleted",
				text: "My secret",
			},
		]);
		const stored = await chat.root.run(async (ctx) => ({
			item: await ctx.db.get("chat_items", itemId),
			reactions: await ctx.db.query("chat_reactions").collect(),
		}));
		expect(stored.reactions).toEqual([]);
		expect(JSON.stringify(stored.item)).not.toContain("My secret");
	});

	it("clears the copy of its words that an older server kept beside them", async () => {
		const chat = await openChat();
		const itemId = await say(chat.seeker, chat, "My secret");
		await chat.root.run((ctx) =>
			ctx.db.patch("chat_items", itemId, { fallbackText: "My secret" })
		);
		await remove(chat.seeker, chat, itemId);
		const stored = await chat.root.run((ctx) =>
			ctx.db.get("chat_items", itemId)
		);
		expect(JSON.stringify(stored)).not.toContain("My secret");
	});

	it("does nothing the second time, as when two phones ask", async () => {
		const chat = await openChat();
		const itemId = await say(chat.seeker, chat, "Hi");
		await remove(chat.seeker, chat, itemId);
		const before = await noticedBy(chat.xolacer, chat);
		await remove(chat.seeker, chat, itemId);
		expect(await noticedBy(chat.xolacer, chat)).toEqual(before);
		expect(await heldIn(chat)).toHaveLength(1);
	});

	it("is for its author alone", async () => {
		const chat = await openChat();
		const itemId = await say(chat.seeker, chat, "Hi");
		await expectCode(
			() => remove(chat.xolacer, chat, itemId),
			"message_unavailable"
		);
		const [event] = (await pageFor(chat.seeker, chat)).slice(-1);
		await expectCode(
			() => remove(chat.xolacer, chat, event?.itemId as Id<"chat_items">),
			"message_unavailable"
		);
		expect(await itemFor(chat.xolacer, chat, itemId)).not.toHaveProperty(
			"removed"
		);
	});

	it.each<[string, (chat: Chat) => Promise<unknown>]>([
		[
			"has ended",
			({ conversationId, root }) =>
				root.run((ctx) =>
					ctx.db.patch("chat_conversations", conversationId, {
						status: "closed",
					})
				),
		],
		[
			"is with someone who blocked them",
			({ root, seeker, xolacer }) =>
				root.run((ctx) =>
					ctx.db.insert("chat_blocks", {
						blockedProfileId: seeker.profileId,
						blockerProfileId: xolacer.profileId,
						createdAt: NOW,
					})
				),
		],
		[
			"is one they were banned from",
			({ root, seeker }) =>
				root.run((ctx) =>
					ctx.db.insert("moderation_restrictions", {
						by: "staff",
						createdAt: NOW,
						kind: "ban",
						profileId: seeker.profileId,
					})
				),
		],
	])(
		"works in a chat that %s: they may always take back their words",
		async (_, stop) => {
			const chat = await openChat();
			const itemId = await say(chat.seeker, chat, "Hi");
			await stop(chat);
			await remove(chat.seeker, chat, itemId);
			expect(await itemFor(chat.xolacer, chat, itemId)).toMatchObject({
				removed: "deleted",
			});
		}
	);

	it("leaves a reply to it with nothing to quote, and an unsent one goes without its quote", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const itemId = await say(seeker, chat, "My secret");
		const reply = await say(xolacer, chat, "A reply", { quoteOf: itemId });
		await remove(seeker, chat, itemId);
		expect(await itemFor(xolacer, chat, reply)).toMatchObject({ quote: null });
		await expectCode(
			() => send(xolacer, chat, "Another", { quoteOf: itemId }),
			"quote_unavailable"
		);
	});

	it("isn't undone by a phone that never heard its message was sent, and tries again", async () => {
		const chat = await openChat();
		const { conversationId, seeker } = chat;
		const message = { clientId: "lost", conversationId, text: "Hi" };
		const { itemId } = await seeker.t.mutation(api.chat.messages.send, message);
		await pass(NEVER);
		await remove(seeker, chat, itemId);
		expect(
			await seeker.t.mutation(api.chat.messages.send, message)
		).toMatchObject({ itemId });
	});
});

describe("deleting a message the other person never had", () => {
	it.each<[string, string, () => void, number]>([
		["is still being checked", "Hi", () => undefined, 50],
		["was blocked", "I'm @quiet.river", () => undefined, NEVER],
		[
			"no check answers about",
			"Hi",
			() => {
				openai.decisions.after = NEVER;
				openai.moderation.after = NEVER;
			},
			50,
		],
	])(
		"one that %s: goes from its author's phone, and the other's is told nothing, then or later",
		async (_, text, answers, after) => {
			answers();
			const chat = await openChat();
			const { root, seeker, xolacer } = chat;
			await say(seeker, chat, "Before");
			const before = await noticedBy(xolacer, chat);
			const itemId = await send(seeker, chat, text);
			await pass(after);
			await remove(seeker, chat, itemId);
			expect(await itemFor(seeker, chat, itemId)).toBeUndefined();

			// The checks, the fallback and the cron all come after.
			await pass(NEVER);
			await root.mutation(internal.chat.moderation.check.releaseStuck, {});
			expect(await noticedBy(xolacer, chat)).toEqual(before);
			expect(await itemFor(seeker, chat, itemId)).toBeUndefined();
			expect(await heldIn(chat)).toMatchObject([{ reason: "deleted", text }]);
		}
	);

	it("keeps the words of a blocked one no longer than that once another is sent in its place", async () => {
		const chat = await openChat();
		const blocked = await say(chat.seeker, chat, "I'm @quiet.river");
		await say(chat.seeker, chat, "I'm River", { replaces: blocked });
		expect(await heldIn(chat)).toMatchObject([
			{ itemId: blocked, reason: "deleted", text: "I'm @quiet.river" },
		]);
		const stored = await chat.root.run((ctx) =>
			ctx.db.get("chat_items", blocked)
		);
		expect(JSON.stringify(stored)).not.toContain("quiet.river");
	});
});
