// @vitest-environment edge-runtime
/**
 * A pair blocked on Stream in one of their two chats. Its row closed alone, so the other chat is
 * carried over as it stood, open or resting, and is over for both all the same (plan §5.1).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import {
	becomeXolacer,
	blockOnStream,
	expectCode,
	openChat,
} from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";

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

type Chat = Awaited<ReturnType<typeof openChat>>;
const { block, end, pickBackUp, rest } = api.xolacers.lifecycle;
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 28, 12);
const SIDES = ["seeker", "xolacer"] as const;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
	};
});

const send = ({ t }: SeededUser, { conversationId }: Chat, text: string) =>
	t.mutation(api.chat.messages.send, { clientId: text, conversationId, text });
const act = ({ t }: SeededUser, how: typeof rest, { conversationId }: Chat) =>
	t.mutation(how, { conversationId });

/** All that this person is shown of the chat. */
async function shownTo({ t }: SeededUser, { conversationId }: Chat) {
	const { page } = await t.query(api.chat.reads.items, {
		conversationId,
		paginationOpts: { cursor: null, numItems: 50 },
	});
	return {
		inbox: await t.query(api.chat.reads.inbox, {}),
		page,
		thread: await t.query(api.chat.reads.thread, { conversationId }),
	};
}
const bothShown = async (chat: Chat) => ({
	seeker: await shownTo(chat.seeker, chat),
	xolacer: await shownTo(chat.xolacer, chat),
});
const coreOf = ({ conversationId, root }: Chat) =>
	root.run(
		async (ctx) =>
			(await ctx.db.get("chat_conversations", conversationId))?.status
	);

/** Each has said something in the chat, before the block counted here. */
async function talked() {
	const chat = await openChat();
	await send(chat.seeker, chat, "Hi");
	await send(chat.xolacer, chat, "Hello");
	return chat;
}

describe("the other chat of a pair blocked on Stream", () => {
	it.each(SIDES)(
		"is the only one the %s sees as ended in their list",
		async (side) => {
			const chat = await openChat();
			const { root, seeker, xolacer } = chat;
			const other = await asNewUser(7, root);
			if (side === "seeker") {
				await becomeXolacer(other);
			}
			const { conversationId } = await openChat(
				side === "seeker"
					? { seeker, xolacer: other }
					: { seeker: other, xolacer }
			);
			await blockOnStream(chat);
			const inbox = await chat[side].t.query(api.chat.reads.inbox, {});
			expect(
				new Map(inbox.map((row) => [row.conversationId, row.status]))
			).toEqual(
				new Map([
					[chat.conversationId, "closed"],
					[conversationId, "open"],
				])
			);
		}
	);

	it.each(SIDES)("reads as one that ended to the %s", async (side) => {
		const ended = await talked();
		await act(ended.xolacer, end, ended);
		const over = await shownTo(ended[side], ended);

		const chat = await talked();
		await blockOnStream(chat);
		const { inbox, thread } = await shownTo(chat[side], chat);
		expect(thread?.composer).toEqual(over.thread?.composer);
		expect(thread).toMatchObject({ status: "closed" });
		expect(thread?.youBlocked).toBeUndefined();
		expect(inbox).toMatchObject([{ status: "closed" }]);
	});

	it.each(SIDES)("takes nothing more from the %s", async (side) => {
		const chat = await talked();
		const { page } = await shownTo(chat[side], chat);
		const { itemId } = page.find(({ mine }) => mine) ?? {};
		if (!itemId) {
			throw new Error("They said nothing");
		}
		await blockOnStream(chat);
		const { conversationId } = chat;
		const before = await bothShown(chat);
		const { t } = chat[side];
		await expectCode(() => send(chat[side], chat, "Still there?"), "ended");
		await expectCode(
			() =>
				t.mutation(api.chat.messages.edit, {
					conversationId,
					itemId,
					text: "Changed",
				}),
			"ended"
		);
		await expectCode(
			() =>
				t.mutation(api.chat.messages.react, {
					conversationId,
					emoji: "👍",
					itemId,
				}),
			"ended"
		);
		expect(await bothShown(chat)).toEqual(before);
	});

	it("tells neither what the other reads there", async () => {
		const chat = await talked();
		await blockOnStream(chat);
		const { page } = await shownTo(chat.xolacer, chat);
		await chat.xolacer.t.mutation(api.chat.reads.markRead, {
			conversationId: chat.conversationId,
			throughItemId: page[0].itemId,
		});
		const { thread } = await shownTo(chat.seeker, chat);
		expect(thread?.theirReadOrdinal).toBeUndefined();
	});

	it("can't be let rest: it is over", async () => {
		const chat = await talked();
		await blockOnStream(chat);
		await expectCode(() => act(chat.xolacer, rest, chat), "ended");
		expect(await coreOf(chat)).toBe("open");
	});

	it("rests once it is quiet, and says so to nobody, nor offers it back", async () => {
		const chat = await talked();
		await blockOnStream(chat);
		const before = await bothShown(chat);
		vi.setSystemTime(NOW + 15 * DAY);
		await chat.root.mutation(internal.xolacers.quiet.sweep, {});
		// It no longer takes one of either person's places.
		expect(await coreOf(chat)).toBe("resting");
		expect(await bothShown(chat)).toEqual(before);
		for (const side of SIDES) {
			await expectCode(() => act(chat[side], pickBackUp, chat), "ended");
		}
	});

	it("says nothing new when the Xolacer ends it", async () => {
		const chat = await talked();
		await blockOnStream(chat);
		const before = await bothShown(chat);
		await act(chat.xolacer, end, chat);
		expect(await coreOf(chat)).toBe("closed");
		const after = await bothShown(chat);
		for (const side of SIDES) {
			expect(after[side].page).toEqual(before[side].page);
			expect(after[side].thread?.composer).toEqual(
				before[side].thread?.composer
			);
		}
	});

	it("says nothing new to the seeker when the Xolacer blocks them again", async () => {
		const chat = await talked();
		await blockOnStream(chat);
		const { page } = await shownTo(chat.seeker, chat);
		await act(chat.xolacer, block, chat);
		expect(await coreOf(chat)).toBe("closed");
		const after = await shownTo(chat.seeker, chat);
		expect(after.page).toEqual(page);
		expect(after.thread?.youBlocked).toBeUndefined();
		expect((await shownTo(chat.xolacer, chat)).thread?.youBlocked).toBe(true);
	});
});
