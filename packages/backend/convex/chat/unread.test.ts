// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { becomeXolacer, expectCode, openChat } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";
import { createConversation } from "./core/conversations";
import { blockMessage, messageById, releaseMessage } from "./core/delivery";
import { addEvent, givePrivateCard, writeMessage } from "./core/timeline";
import { recountUnread, stopCounting } from "./core/unread";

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
	root.run((ctx) => releaseMessage(ctx, itemId, 0));

/** A message that reaches the other person at once. */
async function say(who: SeededUser, chat: Chat) {
	const itemId = await write(who, chat);
	await release(chat, itemId);
	return itemId;
}

const addRested = ({ conversationId, root, xolacer }: Chat) =>
	root.run((ctx) =>
		addEvent(ctx, {
			conversationId,
			event: { actorProfileId: xolacer.profileId, kind: "rested" },
			fallbackText: "Rested",
			now: 0,
		})
	);

const markRead = (
	who: SeededUser,
	{ conversationId }: Chat,
	throughItemId: Id<"chat_items">
) => who.t.mutation(api.chat.reads.markRead, { conversationId, throughItemId });

const rowFor = async (who: SeededUser, { conversationId }: Chat) =>
	(await who.t.query(api.chat.reads.inbox, {})).find(
		(row) => row.conversationId === conversationId
	);

const unreadFor = async (who: SeededUser, chat: Chat) =>
	(await rowFor(who, chat))?.unread;

const badgeFor = async (who: SeededUser) =>
	(await who.t.query(api.chat.reads.badge, {})).unread;

beforeEach(() => {
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => vi.unstubAllEnvs();
});

describe("unread", () => {
	it.each([
		["theirs first", ["theirs", "own"]],
		["your own first", ["own", "theirs"]],
	] as const)(
		"counts their message and not your own, released %s",
		async (_, order) => {
			const chat = await openChat();
			const messages = {
				own: await write(chat.seeker, chat),
				theirs: await write(chat.xolacer, chat),
			};
			expect(await unreadFor(chat.seeker, chat)).toBe(0);

			for (const whose of order) {
				await release(chat, messages[whose]);
			}

			expect(await unreadFor(chat.seeker, chat)).toBe(1);
			expect(await unreadFor(chat.xolacer, chat)).toBe(1);
		}
	);

	it("never counts a message that is blocked", async () => {
		const chat = await openChat();
		const itemId = await write(chat.xolacer, chat);
		await chat.root.run((ctx) => blockMessage(ctx, itemId, "threat"));
		expect(await unreadFor(chat.seeker, chat)).toBe(0);
	});

	it("never counts a timeline event or a private card", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		const itemId = await say(seeker, chat);
		await markRead(xolacer, chat, itemId);
		await addRested(chat);
		await root.run(async (ctx) => {
			const beside = await messageById(ctx, itemId);
			for (const [to, card] of [
				[seeker, { kind: "crisis_resources", resources: [] }],
				[xolacer, { kind: "xolacer_crisis_guide" }],
			] as const) {
				await givePrivateCard(ctx, {
					beside: beside as NonNullable<typeof beside>,
					card: { ...card } as Parameters<typeof givePrivateCard>[1]["card"],
					fallbackText: "",
					now: 0,
					to: to.profileId,
				});
			}
		});
		expect(await unreadFor(seeker, chat)).toBe(0);
		expect(await unreadFor(xolacer, chat)).toBe(0);
	});
});

describe("markRead", () => {
	it("leaves only what was released after the item, however late, often or out of order", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const first = await say(xolacer, chat);
		const second = await say(xolacer, chat);
		await say(seeker, chat);
		const last = await say(xolacer, chat);
		await addRested(chat);
		expect(await unreadFor(seeker, chat)).toBe(3);

		await markRead(seeker, chat, second);
		expect(await unreadFor(seeker, chat)).toBe(1);
		await markRead(seeker, chat, first);
		await markRead(seeker, chat, second);
		expect(await unreadFor(seeker, chat)).toBe(1);

		await markRead(seeker, chat, last);
		await markRead(seeker, chat, second);
		expect(await unreadFor(seeker, chat)).toBe(0);
		// The other person's own count is theirs alone.
		expect(await unreadFor(xolacer, chat)).toBe(1);

		await say(xolacer, chat);
		expect(await unreadFor(seeker, chat)).toBe(1);
	});

	it("goes by the order of release, not of sending", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const slow = await write(xolacer, chat);
		const quick = await say(xolacer, chat);
		await markRead(seeker, chat, quick);
		await release(chat, slow);
		expect(await unreadFor(seeker, chat)).toBe(1);

		const { page } = await seeker.t.query(api.chat.reads.items, {
			conversationId: chat.conversationId,
			paginationOpts: { cursor: null, numItems: 10 },
		});
		const [lastWritten] = page;
		const [lastReleased] = [...page].sort(
			(a, b) => (b.ordinal ?? 0) - (a.ordinal ?? 0)
		);
		expect(lastWritten?.itemId).toBe(quick);
		expect(lastReleased?.itemId).toBe(slow);
		await markRead(seeker, chat, slow);
		expect(await unreadFor(seeker, chat)).toBe(0);
	});

	it("does nothing through an item that isn't the reader's to see", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		await say(xolacer, chat);
		const wren = await asNewUser(3, root);
		await becomeXolacer(wren);
		const other = await openChat({ seeker, xolacer: wren });
		await say(wren, other);
		const elsewhere = await say(wren, other);
		const waiting = await write(xolacer, chat);

		await markRead(seeker, chat, elsewhere);
		await markRead(seeker, chat, waiting);

		expect(await unreadFor(seeker, chat)).toBe(1);
		await release(chat, waiting);
		expect(await unreadFor(seeker, chat)).toBe(2);
	});

	it("changes nothing the other person could notice", async () => {
		const chat = await openChat();
		const { conversationId, seeker, xolacer } = chat;
		const itemId = await say(xolacer, chat);
		const noticed = async () => [
			await xolacer.t.query(api.chat.reads.inbox, {}),
			await xolacer.t.query(api.chat.reads.thread, { conversationId }),
			await chat.root.run((ctx) =>
				ctx.db.get("chat_conversations", conversationId)
			),
		];
		const before = await noticed();
		await markRead(seeker, chat, itemId);
		expect(await noticed()).toEqual(before);
	});

	it("refuses someone who isn't in the conversation", async () => {
		const chat = await openChat();
		const itemId = await say(chat.xolacer, chat);
		const stranger = await asNewUser(3, chat.root);
		await expectCode(() => markRead(stranger, chat, itemId), "chat_not_found");
	});
});

/** `count` messages from this person, released in the order they were written. */
const sayMany = (
	{ conversationId, root }: Chat,
	{ profileId }: SeededUser,
	count: number
) =>
	root.run(async (ctx) => {
		const ids: Id<"chat_items">[] = [];
		for (let i = 0; i < count; i += 1) {
			const { _id } = await writeMessage(ctx, {
				authorProfileId: profileId,
				clientId: `many-${ids.length}`,
				conversationId,
				now: 0,
				text: "Hi",
			});
			await releaseMessage(ctx, _id, 0);
			ids.push(_id);
		}
		return ids;
	});

describe("the stored count", () => {
	it("never drifts from the messages, whatever order things happen in", async () => {
		const chat = await openChat();
		const people = [chat.seeker, chat.xolacer];
		const readTo = [0, 0];
		const written: Id<"chat_items">[] = [];
		// A fixed sequence (a linear congruential generator), so a failure repeats.
		let state = 1301;
		const pick = (below: number) => {
			state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
			return Math.floor((state / 2_147_483_648) * below);
		};
		const itemsNow = () =>
			chat.root.run((ctx) => ctx.db.query("chat_items").collect());

		for (let step = 0; step < 250; step += 1) {
			const who = pick(2);
			const person = people[who] as SeededUser;
			const itemId = written[pick(written.length)];
			const action = pick(10);
			if (action < 3 || !itemId) {
				written.push(await write(person, chat));
			} else if (action < 6) {
				// The check, the fallback and the sweep can all try to release one message.
				await release(chat, itemId);
				await release(chat, itemId);
			} else if (action === 6) {
				await chat.root.run((ctx) => blockMessage(ctx, itemId, "threat"));
			} else if (action === 7) {
				await chat.root.run(async (ctx) => {
					await ctx.db.patch("chat_items", itemId, { deletedAt: 1 });
					await recountUnread(ctx, itemId);
				});
			} else {
				await markRead(person, chat, itemId);
				const item = (await itemsNow()).find(({ _id }) => _id === itemId);
				readTo[who] = Math.max(readTo[who] ?? 0, item?.ordinal ?? 0);
			}

			const items = await itemsNow();
			for (const [i, { profileId }] of people.entries()) {
				const fresh = items.filter(
					(item) =>
						item.type === "message" &&
						item.state === "released" &&
						item.authorProfileId !== profileId &&
						!item.deletedAt &&
						(item.ordinal ?? 0) > (readTo[i] ?? 0)
				).length;
				const stored = await unreadFor(people[i] as SeededUser, chat);
				expect({ step, stored, who: i }).toEqual({
					step,
					stored: fresh,
					who: i,
				});
			}
		}
	});

	it("stops at 100, which stands for that many or more", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const ids = await sayMany(chat, xolacer, 102);
		expect(await unreadFor(seeker, chat)).toBe(100);
		await markRead(seeker, chat, ids[0] as Id<"chat_items">);
		expect(await unreadFor(seeker, chat)).toBe(100);
		await markRead(seeker, chat, ids[4] as Id<"chat_items">);
		expect(await unreadFor(seeker, chat)).toBe(97);
		await markRead(seeker, chat, ids.at(-1) as Id<"chat_items">);
		expect(await unreadFor(seeker, chat)).toBe(0);
	});

	it("keeps the count it had when too much came after to count again", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const [first] = await sayMany(chat, xolacer, 1);
		await sayMany(chat, seeker, 500);
		await sayMany(chat, xolacer, 1);
		await markRead(seeker, chat, first as Id<"chat_items">);
		expect(await unreadFor(seeker, chat)).toBe(2);
	});

	it("forgets a message taken away only for those who hadn't read it", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		const read = await say(xolacer, chat);
		await markRead(seeker, chat, read);
		const unread = await say(xolacer, chat);
		await say(xolacer, chat);
		await root.run(async (ctx) => {
			for (const itemId of [read, unread]) {
				await ctx.db.patch("chat_items", itemId, { hidden: { at: 1 } });
				await recountUnread(ctx, itemId);
			}
		});
		expect(await unreadFor(seeker, chat)).toBe(1);
	});

	it("is cleared as a chat ends, and a message held until then adds nothing", async () => {
		const chat = await openChat();
		const { conversationId, root, seeker, xolacer } = chat;
		await say(xolacer, chat);
		const held = await write(xolacer, chat);
		await root.run(async (ctx) => {
			await ctx.db.patch("chat_conversations", conversationId, {
				status: "closed",
			});
			await stopCounting(ctx, conversationId);
		});
		await release(chat, held);
		expect(await unreadFor(seeker, chat)).toBe(0);
		expect(await badgeFor(seeker)).toBe(0);
	});
});

describe("markUnread", () => {
	it("shows a read chat as unread with no count, until it is read again", async () => {
		const chat = await openChat();
		const { conversationId, seeker, xolacer } = chat;
		const itemId = await say(xolacer, chat);
		await markRead(seeker, chat, itemId);

		await seeker.t.mutation(api.chat.reads.markUnread, { conversationId });

		expect(await rowFor(seeker, chat)).toMatchObject({
			markedUnread: true,
			unread: 0,
		});
		expect(await rowFor(xolacer, chat)).toMatchObject({ markedUnread: false });
		expect(await badgeFor(seeker)).toBe(0);

		await markRead(seeker, chat, itemId);
		expect(await rowFor(seeker, chat)).toMatchObject({ markedUnread: false });
	});

	it("refuses someone who isn't in the conversation", async () => {
		const { conversationId, root } = await openChat();
		const stranger = await asNewUser(3, root);
		await expectCode(
			() => stranger.t.mutation(api.chat.reads.markUnread, { conversationId }),
			"chat_not_found"
		);
	});
});

describe("the badge", () => {
	it("adds up every chat that isn't ended, muted ones too", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		const wren = await asNewUser(3, root);
		await becomeXolacer(wren);
		const muted = await openChat({ seeker, xolacer: wren });
		const ash = await asNewUser(4, root);
		await becomeXolacer(ash);
		const ended = await openChat({ seeker, xolacer: ash });
		await say(xolacer, chat);
		await say(xolacer, chat);
		await say(seeker, chat);
		await say(wren, muted);
		await say(ash, ended);
		await root.run(async (ctx) => {
			for (const state of await ctx.db.query("chat_states").collect()) {
				if (state.conversationId === muted.conversationId) {
					await ctx.db.patch("chat_states", state._id, { mute: {} });
				}
			}
		});
		expect(await badgeFor(seeker)).toBe(4);

		await root.run((ctx) =>
			ctx.db.patch("chat_conversations", ended.conversationId, {
				status: "closed",
			})
		);
		expect(await badgeFor(seeker)).toBe(3);
		expect(await badgeFor(xolacer)).toBe(1);
	});

	it("reads a limited number of chats, those with the most unread first", async () => {
		const { conversationId, root, seeker, xolacer } = await openChat();
		await root.run(async (ctx) => {
			const members = [
				{
					nameShown: "Ember",
					profileId: seeker.profileId,
					role: "seeker" as const,
				},
			];
			for (let i = 0; i < 100; i += 1) {
				const id = await createConversation(ctx, {
					kind: "xolacer_chat",
					members,
					now: 0,
					postingPolicy: "members",
				});
				const state = await ctx.db
					.query("chat_states")
					.withIndex("by_conversation_and_profile", (q) =>
						q.eq("conversationId", id)
					)
					.unique();
				if (state) {
					await ctx.db.patch("chat_states", state._id, { unread: 2 });
				}
			}
		});
		await say(xolacer, { conversationId, root } as Chat);
		expect(await badgeFor(seeker)).toBe(200);
	});

	it("counts every announcement for someone who has never opened them", async () => {
		const { root, seeker, xolacer } = await openChat();
		await root.run(async (ctx) => {
			const conversationId = await createConversation(ctx, {
				kind: "announcements",
				members: [],
				now: 0,
				postingPolicy: "staff_only",
			});
			await ctx.db.patch("chat_conversations", conversationId, {
				lastOrdinal: 3,
			});
			await ctx.db.insert("chat_states", {
				conversationId,
				profileId: xolacer.profileId,
				readOrdinal: 2,
				readSeq: 2,
			});
		});
		expect(await badgeFor(seeker)).toBe(3);
		expect(await badgeFor(xolacer)).toBe(1);
	});
});
