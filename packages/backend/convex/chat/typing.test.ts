// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { expectCode, openChat } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";
import { blockMessage, releaseMessage } from "./core/delivery";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
// A sent message stays held for its check.
vi.mock("./moderation/check", async (original) => ({
	...(await original<typeof import("./moderation/check")>()),
	startCheck: () => Promise.resolve(),
}));

type Chat = Awaited<ReturnType<typeof openChat>>;

const NOW = Date.UTC(2026, 11, 25, 12);

/** `ago` is how long it took to reach the server, or how wrong the phone's clock is. */
const type = (who: SeededUser, { conversationId }: Chat, ago = 0) =>
	who.t.mutation(api.chat.typing.set, {
		conversationId,
		typedAt: Date.now() - ago,
	});

/** What this person is told about the other one typing. */
const shownTo = (who: SeededUser, { conversationId }: Chat) =>
	who.t.query(api.chat.typing.get, { conversationId });

const patchChat = (
	{ conversationId, root }: Chat,
	fields: Partial<Doc<"chat_conversations">>
) =>
	root.run((ctx) => ctx.db.patch("chat_conversations", conversationId, fields));

beforeEach(() => {
	vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

describe("typing", () => {
	it("shows to the other person for 5 seconds, and never to the one typing", async () => {
		const chat = await openChat();
		expect(await shownTo(chat.xolacer, chat)).toBeNull();
		await type(chat.seeker, chat);

		expect(await shownTo(chat.seeker, chat)).toBeNull();
		vi.setSystemTime(NOW + 2000);
		expect(await shownTo(chat.xolacer, chat)).toEqual({
			until: NOW + 5000,
		});
		vi.setSystemTime(NOW + 5000);
		expect(await shownTo(chat.xolacer, chat)).toBeNull();
	});

	it("lasts while they go on", async () => {
		const chat = await openChat();
		await type(chat.seeker, chat);
		vi.setSystemTime(NOW + 3000);
		await type(chat.seeker, chat);
		expect((await shownTo(chat.xolacer, chat))?.until).toBe(NOW + 8000);
	});

	it("writes at most once a second, however often it is told", async () => {
		const chat = await openChat();
		await type(chat.seeker, chat);
		vi.setSystemTime(NOW + 999);
		await type(chat.seeker, chat);
		expect((await shownTo(chat.xolacer, chat))?.until).toBe(NOW + 5000);
		vi.setSystemTime(NOW + 1000);
		await type(chat.seeker, chat);
		expect((await shownTo(chat.xolacer, chat))?.until).toBe(NOW + 6000);
	});

	it("isn't shown when it is told late, or by a phone whose clock is slow, which gets the time", async () => {
		const chat = await openChat();
		for (const ago of [3001, 60_000, Number.NaN]) {
			expect(await type(chat.seeker, chat, ago)).toBe(NOW);
			expect(await shownTo(chat.xolacer, chat)).toBeNull();
		}
		await type(chat.seeker, chat, 3000);
		expect((await shownTo(chat.xolacer, chat))?.until).toBe(NOW + 5000);
	});

	it("shows from a phone whose clock is fast", async () => {
		const chat = await openChat();
		await type(chat.seeker, chat, -3_600_000);
		expect((await shownTo(chat.xolacer, chat))?.until).toBe(NOW + 5000);
	});

	describe("when they send", () => {
		let keys = 0;
		/** They type at `NOW`, and send a second later. */
		async function typedAndSent() {
			const chat = await openChat();
			await type(chat.seeker, chat);
			vi.setSystemTime(NOW + 1000);
			return { chat, itemId: await write(chat) };
		}
		async function write({ conversationId, seeker }: Chat) {
			keys += 1;
			const { itemId } = await seeker.t.mutation(api.chat.messages.send, {
				clientId: `key-${keys}`,
				conversationId,
				text: "Hi",
			});
			return itemId;
		}
		const release = ({ root }: Chat, itemId: Id<"chat_items">) =>
			root.run((ctx) => releaseMessage(ctx, itemId, Date.now()));
		const until = async (chat: Chat) =>
			(await shownTo(chat.xolacer, chat))?.until;

		it("goes on until the message is let through, and ends with it", async () => {
			const { chat, itemId } = await typedAndSent();
			await type(chat.xolacer, chat);
			expect(await until(chat)).toBe(NOW + 5000);
			await release(chat, itemId);
			expect(await until(chat)).toBeUndefined();
			// The other person's own typing goes on.
			expect(await shownTo(chat.seeker, chat)).not.toBeNull();
		});

		it("runs out by itself when the message is blocked, as if they had stopped", async () => {
			const { chat, itemId } = await typedAndSent();
			await chat.root.run((ctx) => blockMessage(ctx, itemId, "threat"));
			expect(await until(chat)).toBe(NOW + 5000);
			vi.setSystemTime(NOW + 5000);
			expect(await until(chat)).toBeUndefined();
		});

		it("doesn't come back when the message is let through after it ran out", async () => {
			const { chat, itemId } = await typedAndSent();
			vi.setSystemTime(NOW + 20_000);
			await release(chat, itemId);
			expect(await until(chat)).toBeUndefined();
		});

		it("goes on past the message once they type again, and then runs out", async () => {
			const { chat, itemId } = await typedAndSent();
			vi.setSystemTime(NOW + 1200);
			await type(chat.seeker, chat);
			vi.setSystemTime(NOW + 1500);
			await release(chat, itemId);
			expect(await until(chat)).toBe(NOW + 6200);
			vi.setSystemTime(NOW + 6200);
			expect(await until(chat)).toBeUndefined();
		});

		it("ends with the message sent after it, not with an earlier one", async () => {
			const { chat, itemId: first } = await typedAndSent();
			vi.setSystemTime(NOW + 1200);
			await type(chat.seeker, chat);
			vi.setSystemTime(NOW + 1400);
			const second = await write(chat);
			await release(chat, first);
			expect(await until(chat)).toBe(NOW + 6200);
			await release(chat, second);
			expect(await until(chat)).toBeUndefined();
		});
	});

	const restrict = (who: "seeker" | "xolacer") => (chat: Chat) =>
		chat.root.run((ctx: MutationCtx) =>
			ctx.db.insert("moderation_restrictions", {
				by: "staff",
				createdAt: NOW,
				kind: "restrict",
				profileId: chat[who].profileId,
				until: NOW + 60_000,
			})
		);
	const block = (by: "seeker" | "xolacer") => (chat: Chat) =>
		chat.root.run((ctx: MutationCtx) =>
			ctx.db.insert("chat_blocks", {
				blockedProfileId:
					chat[by === "seeker" ? "xolacer" : "seeker"].profileId,
				blockerProfileId: chat[by].profileId,
				createdAt: NOW,
			})
		);

	it.each([
		["the one typing is restricted", restrict("seeker")],
		["the one reading is restricted", restrict("xolacer")],
		["the one typing blocked the other", block("seeker")],
		["the one reading blocked the other", block("xolacer")],
		["the chat is locked", (chat) => patchChat(chat, { lock: { at: NOW } })],
		["the chat is resting", (chat) => patchChat(chat, { status: "resting" })],
		["the chat has ended", (chat) => patchChat(chat, { status: "closed" })],
	] as [string, (chat: Chat) => Promise<unknown>][])(
		"shows nothing when %s, whether they typed before or after",
		async (_, stop) => {
			const before = await openChat();
			await type(before.seeker, before);
			await stop(before);
			expect(await shownTo(before.xolacer, before)).toBeNull();

			const after = await openChat();
			await stop(after);
			await type(after.seeker, after);
			expect(await shownTo(after.xolacer, after)).toBeNull();
		}
	);

	it("is refused to someone who isn't in the conversation, who is told nothing", async () => {
		const chat = await openChat();
		await type(chat.seeker, chat);
		const stranger = await asNewUser(3, chat.root);
		await expectCode(() => type(stranger, chat), "chat_not_found");
		expect(await shownTo(stranger, chat)).toBeNull();
	});

	it("runs none of the thread, the list or the badge again", async () => {
		const chat = await openChat();
		const { conversationId, xolacer } = chat;
		const answers = async () => [
			await xolacer.t.query(api.chat.reads.thread, { conversationId }),
			await xolacer.t.query(api.chat.reads.inbox, {}),
			await xolacer.t.query(api.chat.reads.badge, {}),
			// What those read of this chat: a change to a row would run them again.
			await chat.root.run((ctx) => ctx.db.query("chat_states").collect()),
			await chat.root.run((ctx) =>
				ctx.db.get("chat_conversations", conversationId)
			),
		];
		const before = await answers();
		await type(chat.seeker, chat);
		expect(await answers()).toEqual(before);
	});
});
