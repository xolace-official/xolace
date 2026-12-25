// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { becomeXolacer, expectCode, openChat } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	chatCheckMock,
	rateLimiterMock,
} from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
vi.mock("./moderation/check", (check) => chatCheckMock(check));

type ConversationId = Id<"chat_conversations">;

/** The most rows Connect gets. */
const INBOX_LIMIT = 200;
const FIRST_PAGE = { cursor: null, numItems: 20 };

const send = (who: SeededUser, conversationId: ConversationId, text: string) =>
	who.t.mutation(api.chat.messages.send, {
		clientId: `client-${text}`,
		conversationId,
		text,
	});

/** The messages this person reads in the thread, oldest first. */
async function messagesFor(who: SeededUser, conversationId: ConversationId) {
	const { page } = await who.t.query(api.chat.reads.items, {
		conversationId,
		paginationOpts: FIRST_PAGE,
	});
	return page
		.filter((item) => item.type === "message")
		.map((item) => ({ mine: item.mine, text: item.parts[0]?.text }))
		.reverse();
}

beforeEach(() => {
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

describe("a message", () => {
	it("reaches the other person, in the order it was sent", async () => {
		const { conversationId, seeker, xolacer } = await openChat();

		const first = await send(seeker, conversationId, "Hi, is now okay?");
		const second = await send(xolacer, conversationId, "Now is good.");
		expect(first).toMatchObject({ state: "pending" });
		expect(second.seq).toBeGreaterThan(first.seq);

		expect(await messagesFor(seeker, conversationId)).toEqual([
			{ mine: true, text: "Hi, is now okay?" },
			{ mine: false, text: "Now is good." },
		]);
		expect(await messagesFor(xolacer, conversationId)).toEqual([
			{ mine: false, text: "Hi, is now okay?" },
			{ mine: true, text: "Now is good." },
		]);
	});

	it("moves the counters and its sender's read position, which unread and catch-up count from", async () => {
		const { conversationId, root, seeker, xolacer } = await openChat();
		const { itemId } = await send(seeker, conversationId, "Hi");

		const stored = await root.run(async (ctx) => ({
			conversation: await ctx.db.get("chat_conversations", conversationId),
			item: await ctx.db.get("chat_items", itemId),
			states: await ctx.db.query("chat_states").collect(),
		}));
		// The accept's event took seq 1 and revision 1; only a message moves the ordinal.
		expect(stored.item).toMatchObject({ ordinal: 1, seq: 2 });
		expect(stored.conversation).toMatchObject({
			lastOrdinal: 1,
			lastSeq: 2,
			revision: 2,
		});
		const position = (who: SeededUser) =>
			stored.states
				.filter((state) => state.profileId === who.profileId)
				.map(({ readOrdinal, readSeq }) => ({ readOrdinal, readSeq }));
		expect(position(seeker)).toEqual([{ readOrdinal: 1, readSeq: 2 }]);
		expect(position(xolacer)).toEqual([{ readOrdinal: 0, readSeq: 0 }]);
	});

	it("gives its retry key back to its author only", async () => {
		const { conversationId, seeker, xolacer } = await openChat();
		await send(seeker, conversationId, "Hi");
		const keyFor = async (who: SeededUser) =>
			(await who.t.query(api.chat.reads.inbox, {}))[0]?.lastItem?.clientId;
		expect(await keyFor(seeker)).toBe("client-Hi");
		expect(await keyFor(xolacer)).toBeUndefined();
	});

	it("brings an old conversation back into a full inbox", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		const oldest = await openChat();
		for (let n = 0; n < INBOX_LIMIT; n++) {
			await openChat(oldest);
		}
		vi.advanceTimersByTime(1000);
		await send(oldest.xolacer, oldest.conversationId, "Still here?");

		const inbox = await oldest.seeker.t.query(api.chat.reads.inbox, {});
		expect(inbox).toHaveLength(INBOX_LIMIT);
		expect(inbox[0]?.conversationId).toBe(oldest.conversationId);
	});

	it("moves its conversation to the top of the inbox, with the message as its preview", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		const older = await openChat();
		const { root, seeker } = older;
		const wren = await asNewUser(3, root);
		await becomeXolacer(wren);
		vi.advanceTimersByTime(1000);
		const newer = await openChat({ seeker, xolacer: wren });
		const order = async () =>
			(await seeker.t.query(api.chat.reads.inbox, {})).map(
				(row) => row.conversationId
			);
		expect(await order()).toEqual([newer.conversationId, older.conversationId]);

		vi.advanceTimersByTime(1000);
		await send(older.xolacer, older.conversationId, "Still here.");

		expect(await order()).toEqual([older.conversationId, newer.conversationId]);
		const [top] = await seeker.t.query(api.chat.reads.inbox, {});
		expect(top?.lastItem).toMatchObject({
			mine: false,
			parts: [{ text: "Still here.", type: "text" }],
		});
	});

	it("can't be read or sent by anyone outside the conversation", async () => {
		const { conversationId, root, seeker } = await openChat();
		await send(seeker, conversationId, "Between us.");
		const stranger = await asNewUser(3, root);

		expect(
			await stranger.t.query(api.chat.reads.thread, { conversationId })
		).toBeNull();
		await expectCode(
			() => messagesFor(stranger, conversationId),
			"chat_not_found"
		);
		await expectCode(
			() => send(stranger, conversationId, "Hello?"),
			"chat_not_found"
		);
		expect(await messagesFor(seeker, conversationId)).toHaveLength(1);
	});

	it("stays with its author until it is released, and a private item with its one reader", async () => {
		const { conversationId, root, seeker, xolacer } = await openChat();
		await root.run(async (ctx) => {
			const item = {
				author: { kind: "member" as const, profileId: seeker.profileId },
				conversationId,
				createdAt: 0,
				fallbackText: "",
				schemaVersion: 1,
				type: "message" as const,
			};
			const text = (words: string) => [{ text: words, type: "text" as const }];
			await ctx.db.insert("chat_items", {
				...item,
				authorProfileId: seeker.profileId,
				parts: text("pending"),
				seq: 2,
				state: "pending",
			});
			await ctx.db.insert("chat_items", {
				...item,
				authorProfileId: seeker.profileId,
				parts: text("blocked"),
				seq: 3,
				state: "blocked",
			});
			await ctx.db.insert("chat_items", {
				...item,
				audience: seeker.profileId,
				author: { kind: "xolace" },
				parts: text("for the seeker"),
				seq: 3,
				state: "released",
			});
		});

		const texts = async (who: SeededUser) =>
			(await messagesFor(who, conversationId)).map((m) => m.text);
		expect(await texts(seeker)).toEqual([
			"pending",
			"blocked",
			"for the seeker",
		]);
		expect(await texts(xolacer)).toEqual([]);
		const [row] = await xolacer.t.query(api.chat.reads.inbox, {});
		expect(row?.lastItem).toMatchObject({ type: "event" });
	});
});

describe("the thread", () => {
	it("says who the other person is and that they can write", async () => {
		const { conversationId, seeker, xolacer } = await openChat();
		const header = {
			composer: { state: "can_send" },
			conversationId,
			kind: "xolacer_chat",
			status: "open",
		};
		expect(
			await seeker.t.query(api.chat.reads.thread, { conversationId })
		).toMatchObject({ ...header, counterpart: { nameShown: "River" } });
		expect(
			await xolacer.t.query(api.chat.reads.thread, { conversationId })
		).toMatchObject({ ...header, counterpart: { nameShown: "Camper AB12" } });
	});

	it("opens nothing for an id from an old link", async () => {
		const { requestId, seeker } = await openChat();
		for (const conversationId of [requestId, "not-an-id"]) {
			expect(
				await seeker.t.query(api.chat.reads.thread, { conversationId })
			).toBeNull();
		}
	});
});
