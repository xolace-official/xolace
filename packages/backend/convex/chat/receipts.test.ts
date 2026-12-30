// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { openChat } from "../test/fixtures.helpers";
import type { SeededUser } from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";
import { blockMessage, releaseMessage } from "./core/delivery";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
// Every message waits until a test releases or blocks it, in the order it says.
vi.mock("./moderation/check", async (original) => ({
	...(await original<typeof import("./moderation/check")>()),
	startCheck: () => Promise.resolve(),
}));

type Chat = Awaited<ReturnType<typeof openChat>>;

let keys = 0;
async function write(who: SeededUser, { conversationId }: Chat) {
	keys += 1;
	const { itemId } = await who.t.mutation(api.chat.messages.send, {
		clientId: `key-${keys}`,
		conversationId,
		text: `Message ${keys}`,
	});
	return itemId;
}

const release = ({ root }: Chat, itemId: Id<"chat_items">) =>
	root.run((ctx) => releaseMessage(ctx, itemId, Date.now()));

async function say(who: SeededUser, chat: Chat) {
	const itemId = await write(who, chat);
	await release(chat, itemId);
	return itemId;
}

const read = (
	who: SeededUser,
	{ conversationId }: Chat,
	throughItemId: Id<"chat_items">,
	late?: { queued: boolean }
) =>
	who.t.mutation(api.chat.reads.markRead, {
		conversationId,
		throughItemId,
		...late,
	});

const setReceipts = (who: SeededUser, on: boolean) =>
	who.t.mutation(api.chat.settings.setReadReceipts, { on });

/** Everything the two screens get about this chat, for one person. */
async function seenBy(who: SeededUser, { conversationId }: Chat) {
	const [row] = await who.t.query(api.chat.reads.inbox, {});
	const thread = await who.t.query(api.chat.reads.thread, { conversationId });
	const { page } = await who.t.query(api.chat.reads.items, {
		conversationId,
		paginationOpts: { cursor: null, numItems: 20 },
	});
	return { page, row, thread };
}

/** The messages of their own a person sees as read, by the rule the app draws them with. */
async function readOf(who: SeededUser, chat: Chat) {
	const { page, thread } = await seenBy(who, chat);
	return page
		.filter(
			({ mine, ordinal, type }) =>
				mine &&
				type === "message" &&
				ordinal !== undefined &&
				ordinal <= (thread?.theirReadOrdinal ?? 0)
		)
		.map(({ itemId }) => itemId);
}

beforeEach(() => {
	vi.useFakeTimers({ now: Date.UTC(2026, 11, 25, 12), toFake: ["Date"] });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

const aMinutePasses = () => vi.advanceTimersByTime(60_000);

describe("read receipts", () => {
	it("tell each person what the other has read, in the thread and the list", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const first = await say(seeker, chat);
		const second = await say(seeker, chat);
		expect(await readOf(seeker, chat)).toEqual([]);

		await read(xolacer, chat, first);
		expect(await readOf(seeker, chat)).toEqual([first]);
		expect((await seenBy(seeker, chat)).row?.lastItemRead).toBe(false);

		await read(xolacer, chat, second);
		expect(await readOf(seeker, chat)).toEqual([second, first]);
		expect((await seenBy(seeker, chat)).row?.lastItemRead).toBe(true);

		const answer = await say(xolacer, chat);
		await read(seeker, chat, answer);
		expect(await readOf(xolacer, chat)).toEqual([answer]);
		expect((await seenBy(xolacer, chat)).row?.lastItemRead).toBe(true);
		// The last message isn't theirs: nothing to say about it.
		expect((await seenBy(seeker, chat)).row?.lastItemRead).toBe(false);
	});

	it("are kept apart from the reader's own state, which the other's screens never read", async () => {
		const chat = await openChat();
		const { conversationId, root, seeker, xolacer } = chat;
		const first = await say(seeker, chat);
		await read(xolacer, chat, first);
		await read(xolacer, chat, await say(seeker, chat));
		await read(xolacer, chat, first);

		const receipts = await root.run((ctx) =>
			ctx.db.query("chat_receipts").collect()
		);
		expect(
			receipts.map(({ _id, _creationTime, ...receipt }) => receipt)
		).toEqual([{ conversationId, ordinal: 2, profileId: xolacer.profileId }]);
	});

	it.each([
		["the reader", "xolacer"],
		["the author", "seeker"],
	] as const)(
		"tell neither of them anything while %s has them off",
		async (_, off) => {
			const chat = await openChat();
			const { seeker, xolacer } = chat;
			await setReceipts(chat[off], false);
			const mine = await say(seeker, chat);
			const theirs = await say(xolacer, chat);
			const before = [await seenBy(seeker, chat), await seenBy(xolacer, chat)];

			await read(xolacer, chat, mine);
			await read(seeker, chat, theirs);

			// Whole answers, so no field can carry it: only the reader's own count moved.
			const own = { markedUnread: false, readThrough: undefined, unread: 0 };
			expect([await seenBy(seeker, chat), await seenBy(xolacer, chat)]).toEqual(
				before.map((seen) => ({ ...seen, row: { ...seen.row, ...own } }))
			);
			for (const who of [seeker, xolacer]) {
				expect(await readOf(who, chat)).toEqual([]);
				expect(await who.t.query(api.chat.reads.badge, {})).toEqual({
					unread: 0,
				});
			}
		}
	);

	it("go by the order of release: one released late isn't read", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const slow = await write(seeker, chat);
		const quick = await say(seeker, chat);
		await read(xolacer, chat, quick);
		await release(chat, slow);
		expect(await readOf(seeker, chat)).toEqual([quick]);
	});

	it("never show a held or blocked message as read", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		await read(xolacer, chat, await say(seeker, chat));
		const held = await write(seeker, chat);
		expect((await seenBy(seeker, chat)).row).toMatchObject({
			lastItem: { itemId: held, state: "pending" },
			lastItemRead: false,
		});
		await chat.root.run((ctx) => blockMessage(ctx, held, "threat"));
		expect((await seenBy(seeker, chat)).row?.lastItemRead).toBe(false);
		expect(await readOf(seeker, chat)).not.toContain(held);
	});

	it.each([
		["the reader", "xolacer"],
		["the author", "seeker"],
	] as const)(
		"tell nothing by being turned on again by %s, until it is seen with both on",
		async (_, off) => {
			const chat = await openChat();
			const { seeker, xolacer } = chat;
			const known = await say(seeker, chat);
			await read(xolacer, chat, known);
			await setReceipts(chat[off], false);
			const quiet = await say(seeker, chat);
			await read(xolacer, chat, quiet);

			await setReceipts(chat[off], true);
			expect(await readOf(seeker, chat)).toEqual([known]);
			expect((await seenBy(seeker, chat)).row?.lastItemRead).toBe(false);

			// The reader has the chat open again.
			await read(xolacer, chat, quiet);
			expect(await readOf(seeker, chat)).toEqual([quiet, known]);
		}
	);

	it("say no more once one of them has blocked the other", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const known = await say(seeker, chat);
		await read(xolacer, chat, known);
		const last = await say(seeker, chat);
		await chat.root.run((ctx) =>
			ctx.db.insert("chat_blocks", {
				blockedProfileId: seeker.profileId,
				blockerProfileId: xolacer.profileId,
				createdAt: 0,
			})
		);
		await read(xolacer, chat, last);
		expect(await readOf(seeker, chat)).toEqual([known]);
	});

	it("are on until the person turns them off, on every device", async () => {
		const { seeker } = await openChat();
		const setting = () => seeker.t.query(api.chat.settings.get, {});
		expect(await setting()).toEqual({ readReceipts: true });
		await setReceipts(seeker, false);
		expect(await setting()).toEqual({ readReceipts: false });
		await setReceipts(seeker, true);
		expect(await setting()).toEqual({ readReceipts: true });
	});
});

/** Read with no connection, so the server hears of it later. */
describe("a read that waited on the phone", () => {
	const LATE = { queued: true };
	const EITHER = [
		["the reader", "xolacer"],
		["the author", "seeker"],
	] as const;

	it("is told when both had receipts on all along", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		await setReceipts(xolacer, false);
		aMinutePasses();
		await setReceipts(xolacer, true);
		aMinutePasses();
		const mine = await say(seeker, chat);
		aMinutePasses();
		// Saying again that they are on isn't turning them on.
		await setReceipts(xolacer, true);
		await read(xolacer, chat, mine, LATE);
		expect(await readOf(seeker, chat)).toEqual([mine]);
	});

	it.each(EITHER)(
		"isn't told when %s had them off as it was read, and on by the time it arrives",
		async (_, off) => {
			const chat = await openChat();
			const { seeker, xolacer } = chat;
			await setReceipts(chat[off], false);
			aMinutePasses();
			const mine = await say(seeker, chat);
			aMinutePasses();
			await setReceipts(chat[off], true);
			aMinutePasses();
			await read(xolacer, chat, mine, LATE);
			expect(await readOf(seeker, chat)).toEqual([]);
			expect((await seenBy(xolacer, chat)).row?.unread).toBe(0);

			// They have the chat in front of them again.
			await read(xolacer, chat, mine);
			expect(await readOf(seeker, chat)).toEqual([mine]);
		}
	);

	it.each(EITHER)(
		"isn't told when %s turned them off before it arrives, then or once they are on again",
		async (_, off) => {
			const chat = await openChat();
			const { seeker, xolacer } = chat;
			const mine = await say(seeker, chat);
			aMinutePasses();
			await setReceipts(chat[off], false);
			await read(xolacer, chat, mine, LATE);
			expect(await readOf(seeker, chat)).toEqual([]);
			aMinutePasses();
			await setReceipts(chat[off], true);
			expect(await readOf(seeker, chat)).toEqual([]);
		}
	);

	it("never moves back what was read since", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const first = await say(seeker, chat);
		const second = await say(seeker, chat);
		await read(xolacer, chat, second);
		await read(xolacer, chat, first, LATE);
		expect(await readOf(seeker, chat)).toEqual([second, first]);
		expect((await seenBy(xolacer, chat)).row?.unread).toBe(0);
	});
});
