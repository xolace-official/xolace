// @vitest-environment edge-runtime
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import type { ConvexError } from "convex/values";
import {
	beforeEach,
	describe,
	expect,
	it,
	type MockInstance,
	vi,
} from "vitest";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	becomeXolacer,
	expectCode,
	openChat as openPlainChat,
} from "../test/fixtures.helpers";
import {
	asNewUser,
	makeIdentity,
	type SeededUser,
} from "../test/harness.helpers";
import { aggregatesMock, chatCheckMock } from "../test/mocks.helpers";
import { hideMessage } from "./core/removal";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("./moderation/check", (check) => chatCheckMock(check));

type Chat = Awaited<ReturnType<typeof openPlainChat>>;
interface Message {
	clerkUserId?: string;
	clientId?: string;
	quoteOf?: Id<"chat_items">;
	text?: string;
}

const NOW = Date.UTC(2026, 11, 25, 12);

/** An open chat whose sends count against the real limits. */
async function openChat() {
	const chat = await openPlainChat();
	registerRateLimiter(chat.root);
	return chat;
}

/** Another chat of the same seeker's, with someone new. */
async function openAnother({ root, seeker }: Chat, n: number) {
	const xolacer = await asNewUser(n, root);
	await becomeXolacer(xolacer);
	return await openPlainChat({ seeker, xolacer });
}

let keys = 0;
const send = (
	who: SeededUser,
	{ conversationId }: Pick<Chat, "conversationId">,
	message: Message = {}
) => {
	keys += 1;
	return who.t.mutation(api.chat.messages.send, {
		clientId: `key-${keys}`,
		conversationId,
		text: "Hi",
		...message,
	});
};

/** What the thread shows this person, oldest first. */
async function messagesFor(
	who: SeededUser,
	{ conversationId }: Pick<Chat, "conversationId">
) {
	const { page } = await who.t.query(api.chat.reads.items, {
		conversationId,
		paginationOpts: { cursor: null, numItems: 50 },
	});
	return page.filter((item) => item.type === "message").reverse();
}

beforeEach(() => {
	vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

describe("sending again with the same key", () => {
	it("answers with the message already there, as it is now, and adds none", async () => {
		const chat = await openChat();
		const message = { clientId: "once", text: "Hi" };
		const first = await send(chat.seeker, chat, message);
		const again = await send(chat.seeker, chat, message);

		expect(again).toEqual({ ...first, state: "released" });
		expect(await messagesFor(chat.xolacer, chat)).toHaveLength(1);
	});

	it("refuses other words", async () => {
		const chat = await openChat();
		await send(chat.seeker, chat, { clientId: "once", text: "Hi" });
		await expectCode(
			() => send(chat.seeker, chat, { clientId: "once", text: "Bye" }),
			"IDEMPOTENCY_CONFLICT"
		);
	});

	it("answers with one that Xolace removed meanwhile, whose words are gone", async () => {
		const chat = await openChat();
		const message = { clientId: "once", text: "A threat" };
		const { itemId } = await send(chat.seeker, chat, message);
		await chat.root.run(async (ctx) => {
			const item = await ctx.db.get("chat_items", itemId);
			if (item) {
				await hideMessage(ctx, item, { now: Date.now() });
			}
		});
		expect(await send(chat.seeker, chat, message)).toMatchObject({ itemId });
	});

	it("is another person's own message when they use the same key", async () => {
		const chat = await openChat();
		await send(chat.seeker, chat, { clientId: "same", text: "Hi" });
		await send(chat.xolacer, chat, { clientId: "same", text: "Hello" });
		expect(await messagesFor(chat.seeker, chat)).toHaveLength(2);
	});
});

describe("messages sent at the same moment", () => {
	it("each take the next place in the timeline", async () => {
		const chat = await openChat();
		await Promise.all(
			["a", "b", "c", "d", "e", "f"].map((text, index) =>
				send(index % 2 ? chat.xolacer : chat.seeker, chat, { text })
			)
		);
		const items = await chat.root.run((ctx) =>
			ctx.db.query("chat_items").collect()
		);
		// The seeker's tips and the accept's event took the first two places.
		expect(items.map(({ seq }) => seq).sort((a, b) => a - b)).toEqual([
			1, 2, 3, 4, 5, 6, 7, 8,
		]);
	});
});

const HOUR = 3_600_000;

const patchChat = (
	{ conversationId, root }: Chat,
	fields: Partial<Doc<"chat_conversations">>
) =>
	root.run((ctx) => ctx.db.patch("chat_conversations", conversationId, fields));

const restrict = (
	who: SeededUser,
	fields: Partial<Doc<"moderation_restrictions">> = {}
) =>
	who.root.run(async (ctx) => {
		await ctx.db.insert("moderation_restrictions", {
			by: "staff",
			createdAt: NOW - HOUR,
			kind: "restrict",
			profileId: who.profileId,
			until: NOW + HOUR,
			...fields,
		});
	});

const block = (blocker: SeededUser, blocked: SeededUser) =>
	blocker.root.run(async (ctx) => {
		await ctx.db.insert("chat_blocks", {
			blockedProfileId: blocked.profileId,
			blockerProfileId: blocker.profileId,
			createdAt: NOW - HOUR,
		});
	});

const composerFor = async (who: SeededUser, chat: Chat, now = NOW) =>
	(
		await who.t.query(api.chat.reads.thread, {
			conversationId: chat.conversationId,
			now,
		})
	)?.composer;

describe("what stops someone sending", () => {
	it.each<[string, (chat: Chat) => Promise<unknown>]>([
		["resting", (chat) => patchChat(chat, { status: "resting" })],
		["ended", (chat) => patchChat(chat, { status: "closed" })],
		["locked", (chat) => patchChat(chat, { lock: { at: NOW } })],
		["read_only", (chat) => patchChat(chat, { postingPolicy: "staff_only" })],
		["restricted", ({ seeker }) => restrict(seeker)],
		["banned", ({ seeker }) => restrict(seeker, { kind: "ban" })],
		["blocked", ({ seeker, xolacer }) => block(seeker, xolacer)],
		["blocked", ({ seeker, xolacer }) => block(xolacer, seeker)],
	])(
		"%s: the composer says so, and send refuses with the same code",
		async (code, happens) => {
			const chat = await openChat();
			await send(chat.seeker, chat);
			await happens(chat);

			expect(await composerFor(chat.seeker, chat)).toMatchObject({
				state: code,
				text: expect.any(String),
			});
			await expectCode(() => send(chat.seeker, chat), code);
			expect(await messagesFor(chat.seeker, chat)).toHaveLength(1);
		}
	);

	it("says until when, and only stops the person restricted", async () => {
		const chat = await openChat();
		await restrict(chat.seeker);
		const until = NOW + HOUR;

		expect(await composerFor(chat.seeker, chat)).toMatchObject({ until });
		// A phone whose clock is ahead doesn't end it.
		expect(await composerFor(chat.seeker, chat, until + HOUR)).toMatchObject({
			until,
		});
		await expect(send(chat.seeker, chat)).rejects.toMatchObject({
			data: { code: "restricted", until },
		});
		expect(await composerFor(chat.xolacer, chat)).toEqual({
			state: "can_send",
		});
		await send(chat.xolacer, chat);
	});

	it("is over once a restriction runs out, or staff lift it or a ban", async () => {
		const chat = await openChat();
		await restrict(chat.seeker, { until: NOW });
		await restrict(chat.seeker, { liftedAt: NOW });
		await restrict(chat.seeker, { kind: "ban", liftedAt: NOW });

		expect(await composerFor(chat.seeker, chat)).toEqual({ state: "can_send" });
		await send(chat.seeker, chat);
	});

	it("goes by the longest restriction running, and a ban before any", async () => {
		const chat = await openChat();
		await restrict(chat.seeker, { until: NOW + 2 * HOUR });
		await restrict(chat.seeker, { createdAt: NOW });
		expect(await composerFor(chat.seeker, chat)).toMatchObject({
			until: NOW + 2 * HOUR,
		});
		await restrict(chat.seeker, { createdAt: 0, kind: "ban" });
		expect(await composerFor(chat.seeker, chat)).toMatchObject({
			state: "banned",
		});
	});

	it("doesn't reach a chat with someone else", async () => {
		const chat = await openChat();
		const other = await openAnother(chat, 3);
		await block(chat.seeker, chat.xolacer);
		await send(chat.seeker, other);
	});

	it("still answers a retry of a message that went through, whose answer was lost", async () => {
		const chat = await openChat();
		const { itemId } = await send(chat.seeker, chat, { clientId: "once" });
		await restrict(chat.seeker);
		expect(await send(chat.seeker, chat, { clientId: "once" })).toMatchObject({
			itemId,
		});
		await expectCode(() => send(chat.seeker, chat), "restricted");
	});
});

describe("a message kept on the phone", () => {
	it("goes only as the person who wrote it, whoever is signed in by then", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const { itemId } = await send(seeker, chat);
		const writtenBy = makeIdentity(1).subject;
		await expectCode(
			() => send(xolacer, chat, { clerkUserId: writtenBy }),
			"wrong_account"
		);
		await expectCode(
			() =>
				xolacer.t.mutation(api.chat.reads.markRead, {
					clerkUserId: writtenBy,
					conversationId: chat.conversationId,
					throughItemId: itemId,
				}),
			"wrong_account"
		);
		await send(seeker, chat, { clerkUserId: writtenBy });
		expect(await messagesFor(xolacer, chat)).toHaveLength(2);
	});
});

/** Sends until refused: how many went through, and the refusal. */
async function sendUntilRefused(
	who: SeededUser,
	chat: Pick<Chat, "conversationId">
) {
	for (let sent = 0; sent < 100; sent++) {
		try {
			await send(who, chat);
		} catch (error) {
			return { refusal: (error as ConvexError<{ code: string }>).data, sent };
		}
	}
	throw new Error("Nothing refused a hundred sends");
}

describe("sending too fast", () => {
	let logged: MockInstance;
	beforeEach(() => {
		logged = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		return () => logged.mockRestore();
	});

	it("refuses one person after 20 at once, in any chat, until the time it gives", async () => {
		const chat = await openChat();
		const other = await openAnother(chat, 3);
		for (let n = 0; n < 10; n++) {
			await send(chat.seeker, other);
		}
		const { refusal, sent } = await sendUntilRefused(chat.seeker, chat);
		expect(sent).toBe(10);
		// 60 a minute: the next is due in a second.
		expect(refusal).toMatchObject({ code: "rate_limited", retryAfter: 1000 });
		expect(logged).toHaveBeenCalledWith(
			"[chat] send refused",
			expect.objectContaining({
				conversationId: chat.conversationId,
				limit: "chatSend",
				profileId: chat.seeker.profileId,
			})
		);

		vi.setSystemTime(NOW + 1000);
		await send(chat.seeker, chat);
	});

	it("refuses one person after 20 a minute in one chat, and leaves room for the other", async () => {
		const chat = await openChat();
		expect((await sendUntilRefused(chat.seeker, chat)).sent).toBe(20);
		// Their own 60 a minute has refilled by now; this chat's 20 a minute has not.
		vi.setSystemTime(NOW + 1500);
		expect((await sendUntilRefused(chat.seeker, chat)).refusal).toMatchObject({
			code: "rate_limited",
			retryAfter: 1500,
		});
		expect(logged).toHaveBeenLastCalledWith(
			"[chat] send refused",
			expect.objectContaining({ limit: "chatSendInConversation" })
		);
		await send(chat.xolacer, chat);
	});

	it("takes nothing from the other person's share", async () => {
		const chat = await openChat();
		await sendUntilRefused(chat.seeker, chat);
		expect((await sendUntilRefused(chat.xolacer, chat)).sent).toBe(20);
	});

	it("still answers a retry of a message that went through", async () => {
		const chat = await openChat();
		const first = await send(chat.seeker, chat, { clientId: "once" });
		await sendUntilRefused(chat.seeker, chat);
		expect(await send(chat.seeker, chat, { clientId: "once" })).toMatchObject({
			itemId: first.itemId,
		});
	});
});

describe("what a message may be", () => {
	const FAMILY = "\u{1F469}\u200D\u{1F469}\u200D\u{1F467}";

	it("holds 4,000 characters as a person counts them, and one more is too long", async () => {
		const chat = await openChat();
		// Eight UTF-16 units each, one character to whoever typed it.
		const families = FAMILY.repeat(4000);
		await send(chat.seeker, chat, { text: families });
		await expectCode(
			() => send(chat.seeker, chat, { text: `${families}a` }),
			"too_long"
		);
		const [message, ...others] = await messagesFor(chat.xolacer, chat);
		expect(message?.parts).toEqual([{ text: families, type: "text" }]);
		expect(others).toEqual([]);
	});

	it("is no bigger than 4,000 family emoji, however few characters that is", async () => {
		const chat = await openChat();
		const household =
			"\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}".repeat(4000);
		await send(chat.seeker, chat, { text: household });
		// One letter under a pile of accents: one character, 200 KB.
		const piled = `a${"\u0301".repeat(100_000)}`;
		await expectCode(
			() => send(chat.seeker, chat, { text: piled }),
			"too_long"
		);
	});

	// A page of the longest messages, each quoting another, has to fit in what one query may read.
	it("is on its row only once, and every build is still told all of it", async () => {
		const chat = await openChat();
		const text = FAMILY.repeat(4000);
		const { itemId } = await send(chat.seeker, chat, { text });
		const row = await chat.seeker.t.run((ctx) =>
			ctx.db.get("chat_items", itemId)
		);
		expect(JSON.stringify(row).split(text)).toHaveLength(2);
		const [message] = await messagesFor(chat.seeker, chat);
		expect(message?.fallbackText).toBe(text);
	});

	it("is told as it is now, whatever an older server kept beside it", async () => {
		const chat = await openChat();
		const { itemId } = await send(chat.seeker, chat);
		await chat.root.run((ctx) =>
			ctx.db.patch("chat_items", itemId, {
				fallbackText: "Before the edit",
				parts: [{ text: "After it", type: "text" }],
			})
		);
		const [message] = await messagesFor(chat.seeker, chat);
		expect(message?.fallbackText).toBe("After it");
	});

	it("carries a key no longer than an app makes", async () => {
		const chat = await openChat();
		await expect(
			send(chat.seeker, chat, { clientId: "k".repeat(101) })
		).rejects.toThrow("clientId is too long");
	});

	it.each([
		["spaces", " \n "],
		["characters nobody can see", "\u200B\u3164\u200D\uFE0F\u2800"],
	])("isn't only %s", async (_, text) => {
		const chat = await openChat();
		await expectCode(() => send(chat.seeker, chat, { text }), "empty");
	});

	it("may quote a message its author can see", async () => {
		const chat = await openChat();
		const { itemId } = await send(chat.xolacer, chat);
		const reply = await send(chat.seeker, chat, { quoteOf: itemId });
		const saved = await chat.root.run((ctx) =>
			ctx.db.get("chat_items", reply.itemId)
		);
		expect(saved?.quoteOf).toBe(itemId);
	});

	it("may not quote a card for the other person", async () => {
		const chat = await openChat();
		const { itemId } = await send(chat.xolacer, chat);
		await chat.root.run((ctx) =>
			ctx.db.patch("chat_items", itemId, { audience: chat.xolacer.profileId })
		);
		await expectCode(
			() => send(chat.seeker, chat, { quoteOf: itemId }),
			"quote_unavailable"
		);
	});

	it("may not quote what came before its author joined", async () => {
		const chat = await openChat();
		const before = await send(chat.xolacer, chat);
		const after = await send(chat.xolacer, chat);
		await chat.root.run(async (ctx) => {
			const first = await ctx.db.get("chat_items", after.itemId);
			for (const member of await ctx.db.query("chat_members").take(10)) {
				if (first && member.profileId === chat.seeker.profileId) {
					await ctx.db.patch("chat_members", member._id, {
						joinedAtSeq: first.seq,
					});
				}
			}
		});
		await send(chat.seeker, chat, { quoteOf: after.itemId });
		await expectCode(
			() => send(chat.seeker, chat, { quoteOf: before.itemId }),
			"quote_unavailable"
		);
	});

	it.each<[string, Partial<Doc<"chat_items">>]>([
		["was deleted", { deletedAt: 1 }],
		["was removed by Xolace", { hidden: { at: 1 } }],
		["isn't a message", { type: "event" }],
	])("may not quote what %s", async (_, fields) => {
		const chat = await openChat();
		const { itemId } = await send(chat.xolacer, chat);
		await chat.root.run((ctx) => ctx.db.patch("chat_items", itemId, fields));
		await expectCode(
			() => send(chat.seeker, chat, { quoteOf: itemId }),
			"quote_unavailable"
		);
	});

	it("may not quote another chat's, or one its author can't see yet", async () => {
		const chat = await openChat();
		const other = await openAnother(chat, 3);
		const elsewhere = await send(chat.seeker, other);
		const unseen = await send(chat.xolacer, chat);
		await chat.root.run((ctx) =>
			ctx.db.patch("chat_items", unseen.itemId, { state: "pending" })
		);
		for (const { itemId } of [elsewhere, unseen]) {
			await expectCode(
				() => send(chat.seeker, chat, { quoteOf: itemId }),
				"quote_unavailable"
			);
		}
	});
});
