// @vitest-environment edge-runtime
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
import { aggregatesMock } from "../test/mocks.helpers";
import { blockMessage, messageById, releaseMessage } from "./core/delivery";
import { givePrivateCard } from "./core/timeline";

vi.mock("../lib/aggregates", () => aggregatesMock());
// A sent message stays held until a test lets it through.
vi.mock("./moderation/check", async (original) => ({
	...(await original<typeof import("./moderation/check")>()),
	startCheck: () => Promise.resolve(),
}));

type Chat = Awaited<ReturnType<typeof openPlainChat>>;
type ItemId = Id<"chat_items">;

const NOW = Date.UTC(2026, 11, 25, 12);

/** An open chat whose reactions count against the real limit. */
async function openChat() {
	const chat = await openPlainChat();
	registerRateLimiter(chat.root);
	return chat;
}

let keys = 0;
async function write(who: SeededUser, { conversationId }: Chat, text = "Hi") {
	keys += 1;
	const { itemId } = await who.t.mutation(api.chat.messages.send, {
		clientId: `key-${keys}`,
		conversationId,
		text,
	});
	return itemId;
}
async function say(who: SeededUser, chat: Chat, text?: string) {
	const itemId = await write(who, chat, text);
	await chat.root.run((ctx) => releaseMessage(ctx, itemId, Date.now()));
	return itemId;
}
const react = (
	who: SeededUser,
	{ conversationId }: Pick<Chat, "conversationId">,
	itemId: ItemId,
	emoji: string | null,
	clerkUserId?: string
) =>
	who.t.mutation(api.chat.messages.react, {
		clerkUserId,
		conversationId,
		emoji,
		itemId,
	});
const change = (
	{ root }: Chat,
	itemId: ItemId,
	fields: Partial<Doc<"chat_items">>
) => root.run((ctx) => ctx.db.patch("chat_items", itemId, fields));

/** The reactions this person's phone shows on one message, in both ways it can load it. */
async function shownTo(
	who: SeededUser,
	{ conversationId }: Chat,
	itemId: ItemId
) {
	const { page } = await who.t.query(api.chat.reads.items, {
		conversationId,
		paginationOpts: { cursor: null, numItems: 50 },
	});
	const part = await who.t.query(api.chat.reads.around, {
		conversationId,
		itemId,
	});
	const [inPage, inPart] = [page, part?.page ?? []].map(
		(items) => items.find((item) => item.itemId === itemId)?.reactions
	);
	expect(inPart).toEqual(inPage);
	return inPage;
}

beforeEach(() => {
	vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

describe("a reaction", () => {
	it("shows to both, is replaced by the next, and goes with null", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const itemId = await say(xolacer, chat);
		expect(await shownTo(seeker, chat, itemId)).toBeUndefined();

		await react(seeker, chat, itemId, "❤️");
		expect(await shownTo(seeker, chat, itemId)).toEqual([
			{ emoji: "❤️", mine: true },
		]);
		expect(await shownTo(xolacer, chat, itemId)).toEqual([
			{ emoji: "❤️", mine: false },
		]);

		await react(xolacer, chat, itemId, "❤️");
		await react(seeker, chat, itemId, "🙏");
		expect(await shownTo(seeker, chat, itemId)).toEqual([
			{ emoji: "🙏", mine: true },
			{ emoji: "❤️", mine: false },
		]);

		await react(seeker, chat, itemId, null);
		expect(await shownTo(seeker, chat, itemId)).toEqual([
			{ emoji: "❤️", mine: false },
		]);
	});

	it("stays one a person, however often or from how many phones it is sent", async () => {
		const chat = await openChat();
		const itemId = await say(chat.xolacer, chat);
		await Promise.allSettled(
			["❤️", "❤️", "👍", "👍"].map((emoji) =>
				react(chat.seeker, chat, itemId, emoji)
			)
		);
		expect(await shownTo(chat.xolacer, chat, itemId)).toHaveLength(1);
	});

	it("goes only as the person who gave it, whoever is signed in by then", async () => {
		const chat = await openChat();
		const itemId = await say(chat.xolacer, chat);
		const seekers = makeIdentity(1).subject;
		await expectCode(
			() => react(chat.xolacer, chat, itemId, "❤️", seekers),
			"wrong_account"
		);
		await react(chat.seeker, chat, itemId, "❤️", seekers);
	});

	it("goes from a message that is deleted or removed", async () => {
		const chat = await openChat();
		for (const gone of [{ deletedAt: 1 }, { hidden: { at: 1 } }]) {
			const itemId = await say(chat.xolacer, chat);
			await react(chat.seeker, chat, itemId, "❤️");
			await change(chat, itemId, gone);
			expect(await shownTo(chat.xolacer, chat, itemId)).toBeUndefined();
		}
	});
});

describe("what may be a reaction", () => {
	it.each([
		["a skin tone", "👍🏽"],
		["a flag", "🇬🇭"],
		["a flag spelled in tags", "🏴󠁧󠁢󠁥󠁮󠁧󠁿"],
		["a family", "👨‍👩‍👧‍👦"],
		["a keycap", "1️⃣"],
	])("%s is one emoji", async (_, emoji) => {
		const chat = await openChat();
		const itemId = await say(chat.xolacer, chat);
		await react(chat.seeker, chat, itemId, emoji);
		expect(await shownTo(chat.xolacer, chat, itemId)).toEqual([
			{ emoji, mine: false },
		]);
	});

	it("isn't text, nothing, or more than one emoji", async () => {
		const chat = await openChat();
		const itemId = await say(chat.xolacer, chat);
		for (const not of [
			"",
			" ",
			"a",
			"1",
			"ok",
			"❤️❤️",
			"❤️ ",
			"❤️a",
			"🇬",
			"\uFE0F",
		]) {
			await expectCode(
				() => react(chat.seeker, chat, itemId, not),
				"not_an_emoji"
			);
		}
		expect(await shownTo(chat.xolacer, chat, itemId)).toBeUndefined();
	});
});

/** Messages the seeker can't react to, each made in its chat. */
const NOT_FOR_REACTIONS: Record<string, (chat: Chat) => Promise<ItemId>> = {
	"a card of theirs": async (chat) => {
		const itemId = await say(chat.xolacer, chat);
		return await chat.root.run(async (ctx) => {
			const beside = await messageById(ctx, itemId);
			if (!beside) {
				throw new Error("Nothing to put the card beside");
			}
			await givePrivateCard(ctx, {
				beside,
				card: { kind: "crisis_resources", resources: [] },
				fallbackText: "A card",
				now: Date.now(),
				to: chat.seeker.profileId,
			});
			const [card] = await ctx.db.query("chat_items").order("desc").take(1);
			return card?._id as ItemId;
		});
	},
	"a deleted message": async (chat) => {
		const itemId = await say(chat.xolacer, chat);
		await change(chat, itemId, { deletedAt: 1 });
		return itemId;
	},
	"a message from another chat": async (chat) => {
		const xolacer = await asNewUser(3, chat.root);
		await becomeXolacer(xolacer);
		const other = await openPlainChat({ seeker: chat.seeker, xolacer });
		return await say(xolacer, other);
	},
	"a message from before they joined": async (chat) => {
		const itemId = await say(chat.xolacer, chat);
		await chat.root.run(async (ctx) => {
			const item = await messageById(ctx, itemId);
			for (const member of await ctx.db.query("chat_members").take(10)) {
				if (item && member.profileId === chat.seeker.profileId) {
					await ctx.db.patch("chat_members", member._id, {
						joinedAtSeq: item.seq + 1,
					});
				}
			}
		});
		return itemId;
	},
	"a message Xolace removed": async (chat) => {
		const itemId = await say(chat.xolacer, chat);
		await change(chat, itemId, { hidden: { at: 1 } });
		return itemId;
	},
	"a timeline event": async (chat) => {
		const { page } = await chat.seeker.t.query(api.chat.reads.items, {
			conversationId: chat.conversationId,
			paginationOpts: { cursor: null, numItems: 1 },
		});
		return page[0]?.itemId as ItemId;
	},
	"one of the other person's that is held": (chat) => write(chat.xolacer, chat),
	"one of the other person's that was blocked": async (chat) => {
		const itemId = await write(chat.xolacer, chat);
		await chat.root.run((ctx) => blockMessage(ctx, itemId, "threat"));
		return itemId;
	},
	"one of their own that is held": (chat) => write(chat.seeker, chat),
	"one that isn't there": async (chat) => {
		const itemId = await say(chat.xolacer, chat);
		await chat.root.run((ctx) => ctx.db.delete("chat_items", itemId));
		return itemId;
	},
};

describe("what can't be reacted to", () => {
	it.each(Object.entries(NOT_FOR_REACTIONS))(
		"%s: refused as one that isn't there is",
		async (_, make) => {
			const chat = await openChat();
			const itemId = await make(chat);
			await expect(react(chat.seeker, chat, itemId, "❤️")).rejects.toMatchObject(
				{
					data: {
						code: "message_unavailable",
						message: "This message isn't available.",
					},
				}
			);
		}
	);

	it("is anything in a chat that isn't theirs", async () => {
		const chat = await openChat();
		const itemId = await say(chat.xolacer, chat);
		const stranger = await asNewUser(3, chat.root);
		await expectCode(
			() => react(stranger, chat, itemId, "❤️"),
			"chat_not_found"
		);
	});
});

describe("who may react", () => {
	it.each<[string, (chat: Chat) => Promise<unknown>]>([
		[
			"resting",
			({ conversationId, root }) =>
				root.run((ctx) =>
					ctx.db.patch("chat_conversations", conversationId, {
						status: "resting",
					})
				),
		],
		[
			"blocked",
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
			"banned",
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
		"nobody who couldn't send: %s, and what is there stays",
		async (code, happens) => {
			const chat = await openChat();
			const itemId = await say(chat.xolacer, chat);
			await react(chat.seeker, chat, itemId, "❤️");
			await happens(chat);
			await expectCode(() => react(chat.seeker, chat, itemId, "👍"), code);
			await expectCode(() => react(chat.seeker, chat, itemId, null), code);
			expect(await shownTo(chat.xolacer, chat, itemId)).toEqual([
				{ emoji: "❤️", mine: false },
			]);
		}
	);

	it("only so fast: 60 a minute, whoever else reacts", async () => {
		const logged = vi
			.spyOn(console, "warn")
			.mockImplementation(() => undefined);
		const chat = await openChat();
		const itemId = await say(chat.xolacer, chat);
		for (let n = 0; n < 60; n++) {
			await react(chat.seeker, chat, itemId, n % 2 ? "❤️" : "👍");
		}
		await expect(react(chat.seeker, chat, itemId, "🙏")).rejects.toMatchObject({
			data: { code: "rate_limited", retryAfter: 1000 },
		});
		await react(chat.xolacer, chat, itemId, "🙏");
		logged.mockRestore();
	});
});

describe("what a reaction tells the other person", () => {
	it("is itself and nothing else: no unread, no read receipt, no new place in the list", async () => {
		const chat = await openChat();
		const { conversationId, seeker, xolacer } = chat;
		const mine = await say(xolacer, chat);
		await say(seeker, chat);
		await xolacer.t.mutation(api.chat.states.archive, { conversationId });
		await seeker.t.mutation(api.chat.typing.set, {
			conversationId,
			typedAt: Date.now(),
		});
		const told = async () => {
			const { page: archived } = await xolacer.t.query(
				api.chat.reads.archived,
				{ paginationOpts: { cursor: null, numItems: 10 } }
			);
			const thread = await xolacer.t.query(api.chat.reads.thread, {
				conversationId,
				now: NOW,
			});
			return {
				archived: archived.map((row) => ({ ...row, revision: 0 })),
				badge: await xolacer.t.query(api.chat.reads.badge, {}),
				inbox: await xolacer.t.query(api.chat.reads.inbox, {}),
				thread: { ...thread, revision: 0 },
				typing: await xolacer.t.query(api.chat.typing.get, { conversationId }),
			};
		};
		const revision = async () =>
			(
				await xolacer.t.query(api.chat.reads.thread, {
					conversationId,
					now: NOW,
				})
			)?.revision ?? 0;
		const [before, first] = [await told(), await revision()];
		vi.advanceTimersByTime(1000);

		await react(seeker, chat, mine, "❤️");
		expect(await told()).toEqual(before);
		// A saved copy follows each change, and only a change.
		expect(await revision()).toBe(first + 1);
		await react(seeker, chat, mine, "❤️");
		expect(await revision()).toBe(first + 1);
	});
});
