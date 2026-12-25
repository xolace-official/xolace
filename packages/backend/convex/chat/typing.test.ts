// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { expectCode, openChat } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
// A sent message stays held for its check.
vi.mock("./moderation/check", async (original) => ({
	...(await original<typeof import("./moderation/check")>()),
	startCheck: () => Promise.resolve(),
}));

type Chat = Awaited<ReturnType<typeof openChat>>;

const NOW = Date.UTC(2026, 11, 25, 12);

const type = (who: SeededUser, { conversationId }: Chat) =>
	who.t.mutation(api.chat.typing.set, { conversationId });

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
			leftMs: 3000,
			until: NOW + 5000,
		});
		vi.setSystemTime(NOW + 5000);
		expect(await shownTo(chat.xolacer, chat)).toBeNull();
	});

	it("lasts while they go on, writing no more than it has to", async () => {
		const chat = await openChat();
		await type(chat.seeker, chat);
		vi.setSystemTime(NOW + 500);
		await type(chat.seeker, chat);
		expect((await shownTo(chat.xolacer, chat))?.until).toBe(NOW + 5000);
		vi.setSystemTime(NOW + 3000);
		await type(chat.seeker, chat);
		expect((await shownTo(chat.xolacer, chat))?.until).toBe(NOW + 8000);
	});

	it("stops as they send, while the message is still held", async () => {
		const chat = await openChat();
		const { conversationId, seeker, xolacer } = chat;
		await type(seeker, chat);
		await type(xolacer, chat);
		await seeker.t.mutation(api.chat.messages.send, {
			clientId: "a",
			conversationId,
			text: "Hi",
		});
		expect(await shownTo(xolacer, chat)).toBeNull();
		// The other person's own typing goes on.
		expect(await shownTo(seeker, chat)).not.toBeNull();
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
