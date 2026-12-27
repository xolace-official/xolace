// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { becomeXolacer, expectCode, openChat } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";
import { createConversation } from "./core/conversations";
import { blockMessage, messageById, releaseMessage } from "./core/delivery";
import { endConversation, restConversation } from "./core/lifecycle";
import { addEvent, givePrivateCard, writeMessage } from "./core/timeline";
import { recountUnread, startCounting } from "./core/unread";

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
	throughItemId: Id<"chat_items">,
	queued = false
) =>
	who.t.mutation(api.chat.reads.markRead, {
		conversationId,
		queued,
		throughItemId,
	});

const rowFor = async (who: SeededUser, { conversationId }: Chat) =>
	(await who.t.query(api.chat.reads.inbox, {})).find(
		(row) => row.conversationId === conversationId
	);

const unreadFor = async (who: SeededUser, chat: Chat) =>
	(await rowFor(who, chat))?.unread;

const badgeFor = async (who: SeededUser) =>
	(await who.t.query(api.chat.reads.badge, {})).unread;

const stateFor = ({ conversationId, root }: Chat, { profileId }: SeededUser) =>
	root.run((ctx) =>
		ctx.db
			.query("chat_states")
			.withIndex("by_conversation_and_profile", (q) =>
				q.eq("conversationId", conversationId).eq("profileId", profileId)
			)
			.unique()
	);

const end = ({ conversationId, root }: Chat) =>
	root.run((ctx) => endConversation(ctx, conversationId, 0));

const remove = (
	who: SeededUser,
	{ conversationId }: Chat,
	itemId: Id<"chat_items">
) => who.t.mutation(api.chat.messages.remove, { conversationId, itemId });

const reopen = ({ conversationId, root }: Chat) =>
	root.run(async (ctx) => {
		await ctx.db.patch("chat_conversations", conversationId, {
			status: "open",
		});
		await startCounting(ctx, conversationId);
	});

const changeMember = (
	{ conversationId, root }: Chat,
	{ profileId }: SeededUser,
	change: { access?: "none" | "read_write"; state?: "active" | "left" }
) =>
	root.run(async (ctx) => {
		const member = await ctx.db
			.query("chat_members")
			.withIndex("by_conversation_and_profile", (q) =>
				q.eq("conversationId", conversationId).eq("profileId", profileId)
			)
			.unique();
		if (member) {
			await ctx.db.patch("chat_members", member._id, change);
		}
	});

const leave = (chat: Chat, who: SeededUser) =>
	changeMember(chat, who, { state: "left" });

async function comeBack(chat: Chat, who: SeededUser) {
	await changeMember(chat, who, { state: "active" });
	await chat.root.run((ctx) => startCounting(ctx, chat.conversationId));
}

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

	it("isn't counted for someone who has left", async () => {
		const chat = await openChat();
		await leave(chat, chat.seeker);
		await say(chat.xolacer, chat);
		expect((await stateFor(chat, chat.seeker))?.unread ?? 0).toBe(0);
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
		const before = await stateFor(chat, seeker);
		await markRead(seeker, chat, slow);
		expect(await unreadFor(seeker, chat)).toBe(0);
		// The slow one was written first, so by that order they had already read past it.
		expect((await stateFor(chat, seeker))?.readSeq).toBe(before?.readSeq);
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

		let open = true;
		const here = [true, true];

		const moves = {
			block: (itemId: Id<"chat_items">) =>
				chat.root.run((ctx) => blockMessage(ctx, itemId, "threat")),
			comeOrGo: async (_: Id<"chat_items">, who: number) => {
				here[who] = !here[who];
				const move = here[who] ? comeBack : leave;
				await move(chat, people[who] as SeededUser);
			},
			endOrReopen: async () => {
				open = !open;
				await (open ? reopen : end)(chat);
			},
			read: async (itemId: Id<"chat_items">, who: number) => {
				if (here[who]) {
					await markRead(people[who] as SeededUser, chat, itemId);
					const item = (await itemsNow()).find(({ _id }) => _id === itemId);
					readTo[who] = Math.max(readTo[who] ?? 0, item?.ordinal ?? 0);
				}
			},
			release: async (itemId: Id<"chat_items">) => {
				// The check, the fallback and the sweep can all try to release one message.
				await release(chat, itemId);
				await release(chat, itemId);
			},
			takeAway: (itemId: Id<"chat_items">) =>
				chat.root.run(async (ctx) => {
					await ctx.db.patch(
						"chat_items",
						itemId,
						pick(2) ? { deletedAt: 1 } : { hidden: { at: 1 } }
					);
					await recountUnread(ctx, itemId);
				}),
			write: async (_: Id<"chat_items">, who: number) => {
				if (open && here[who]) {
					written.push(await write(people[who] as SeededUser, chat));
				}
			},
		};
		// More often what happens more often.
		const order = [
			...["write", "write", "write", "write", "release", "release", "release"],
			...["read", "read", "block", "takeAway", "endOrReopen", "comeOrGo"],
		] as (keyof typeof moves)[];

		written.push(await write(chat.xolacer, chat));
		let compared = 0;
		for (let step = 0; step < 400; step += 1) {
			const move = order[pick(order.length)] as keyof typeof moves;
			const itemId = written[pick(written.length)] as Id<"chat_items">;
			await moves[move](itemId, pick(2));

			const items = await itemsNow();
			for (const [who, person] of people.entries()) {
				if (!here[who]) {
					continue;
				}
				const fresh = items.filter(
					(item) =>
						item.type === "message" &&
						item.state === "released" &&
						item.authorProfileId !== person.profileId &&
						!(item.deletedAt || item.hidden) &&
						(item.ordinal ?? 0) > (readTo[who] ?? 0)
				).length;
				const stored = await unreadFor(person, chat);
				expect({ move, step, stored, who }).toEqual({
					move,
					step,
					stored: open ? fresh : 0,
					who,
				});
				compared += stored ? 1 : 0;
			}
		}
		// Enough of it with something unread to mean anything.
		expect(compared).toBeGreaterThan(100);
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

	it("gives way to a dot as a chat ends, until they read what was left", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const goodbye = await say(xolacer, chat);
		await end(chat);
		expect(await rowFor(seeker, chat)).toMatchObject({
			markedUnread: true,
			unread: 0,
		});
		expect(await badgeFor(seeker)).toBe(0);
		// Nothing was waiting for the one who said it.
		expect(await rowFor(xolacer, chat)).toMatchObject({ markedUnread: false });

		await markRead(seeker, chat, goodbye);
		expect(await rowFor(seeker, chat)).toMatchObject({ markedUnread: false });
	});

	it.each([
		["now", false],
		["earlier, on a phone that only now has a connection", true],
	])(
		"keeps the dot for what came after what they read %s",
		async (_, queued) => {
			const chat = await openChat();
			const { seeker, xolacer } = chat;
			const first = await say(xolacer, chat);
			const second = await say(xolacer, chat);
			const goodbye = await say(xolacer, chat);
			// Their own words, and what the chat says of itself, are nothing to read.
			await say(seeker, chat);
			await addRested(chat);
			await end(chat);

			await markRead(seeker, chat, second, queued);
			expect(await rowFor(seeker, chat)).toMatchObject({ markedUnread: true });
			await markRead(seeker, chat, first, queued);
			expect(await rowFor(seeker, chat)).toMatchObject({ markedUnread: true });
			await markRead(seeker, chat, goodbye, queued);
			expect(await rowFor(seeker, chat)).toMatchObject({ markedUnread: false });
		}
	);

	it("loses its dot when all that was unread is taken away, and only then", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const first = await say(xolacer, chat);
		const last = await say(xolacer, chat);
		await end(chat);
		await remove(xolacer, chat, first);
		expect(await rowFor(seeker, chat)).toMatchObject({ markedUnread: true });
		await remove(xolacer, chat, last);
		expect(await rowFor(seeker, chat)).toMatchObject({ markedUnread: false });
	});

	it("keeps a mark they made themselves, whatever is taken away or reopened", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const only = await say(xolacer, chat);
		await seeker.t.mutation(api.chat.reads.markUnread, {
			conversationId: chat.conversationId,
		});
		await end(chat);
		await remove(xolacer, chat, only);
		expect(await rowFor(seeker, chat)).toMatchObject({ markedUnread: true });
		await reopen(chat);
		expect(await rowFor(seeker, chat)).toMatchObject({
			markedUnread: true,
			unread: 0,
		});
	});

	it("keeps one they put back after reading what was left as it ended", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const last = await say(xolacer, chat);
		await end(chat);
		await markRead(seeker, chat, last);
		expect(await rowFor(seeker, chat)).toMatchObject({ markedUnread: false });
		await seeker.t.mutation(api.chat.reads.markUnread, {
			conversationId: chat.conversationId,
		});
		await reopen(chat);
		expect(await rowFor(seeker, chat)).toMatchObject({ markedUnread: true });
	});

	it("has no dot left over once reopened, with what was unread counted or gone", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		await say(xolacer, chat);
		await end(chat);
		await reopen(chat);
		expect(await rowFor(seeker, chat)).toMatchObject({
			markedUnread: false,
			unread: 1,
		});
	});

	it.each([
		["nothing", 0],
		["one", 1],
	])(
		"counts %s after a reopen, past more of their own messages than a recount reads",
		async (_, theirs) => {
			const chat = await openChat();
			const { seeker, xolacer } = chat;
			await sayMany(chat, seeker, 501);
			await sayMany(chat, xolacer, theirs);
			await end(chat);
			await reopen(chat);
			expect(await unreadFor(seeker, chat)).toBe(theirs);
		}
	);

	it("keeps its count when it only rested, past more than a recount reads", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		await sayMany(chat, seeker, 501);
		await sayMany(chat, xolacer, 3);
		await root.run((ctx) => restConversation(ctx, chat.conversationId));
		await reopen(chat);
		expect(await rowFor(seeker, chat)).toMatchObject({
			markedUnread: false,
			unread: 3,
		});
	});

	it("comes back whole when the chat is reopened", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const read = await say(xolacer, chat);
		await markRead(seeker, chat, read);
		await say(xolacer, chat);
		await say(xolacer, chat);
		await end(chat);
		await reopen(chat);
		expect(await unreadFor(seeker, chat)).toBe(2);
		await say(xolacer, chat);
		expect(await unreadFor(seeker, chat)).toBe(3);
		expect(await badgeFor(seeker)).toBe(3);
	});

	it("takes in what was said while the person was away", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		await say(xolacer, chat);
		await leave(chat, seeker);
		await say(xolacer, chat);
		await comeBack(chat, seeker);
		expect(await unreadFor(seeker, chat)).toBe(2);
	});
});

describe("markUnread", () => {
	it("is over once they read something new", async () => {
		const chat = await openChat();
		const { conversationId, seeker, xolacer } = chat;
		const itemId = await say(xolacer, chat);
		await seeker.t.mutation(api.chat.reads.markUnread, { conversationId });
		await markRead(seeker, chat, itemId);
		expect(await rowFor(seeker, chat)).toMatchObject({
			markedUnread: false,
			unread: 0,
		});
	});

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

	it("outlasts a read made before it, on a phone that only now has a connection", async () => {
		const chat = await openChat();
		const { conversationId, seeker, xolacer } = chat;
		const itemId = await say(xolacer, chat);
		await markRead(seeker, chat, itemId);
		await seeker.t.mutation(api.chat.reads.markUnread, { conversationId });
		await markRead(seeker, chat, itemId, true);
		expect(await rowFor(seeker, chat)).toMatchObject({ markedUnread: true });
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

describe("reading a chat from its row", () => {
	const readRow = async (who: SeededUser, chat: Chat) => {
		const through = (await rowFor(who, chat))?.readThrough;
		await markRead(who, chat, through?.itemId as Id<"chat_items">);
		return through?.itemId;
	};

	it("reads through what the other person said last, as opening it does", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const late = await write(xolacer, chat);
		await say(xolacer, chat);
		await release(chat, late);
		await say(seeker, chat);
		// The row shows this one, which only its author has.
		await write(seeker, chat);

		expect(await readRow(seeker, chat)).toBe(late);
		const row = await rowFor(seeker, chat);
		expect(row?.unread).toBe(0);
		expect(row).not.toHaveProperty("readThrough");
	});

	it("clears a dot put on a chat where only they have written", async () => {
		const chat = await openChat();
		const { conversationId, seeker } = chat;
		await say(seeker, chat);
		await seeker.t.mutation(api.chat.reads.markUnread, { conversationId });
		await readRow(seeker, chat);
		expect(await rowFor(seeker, chat)).toMatchObject({ markedUnread: false });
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

	it("can leave out the chat being read, for the number on its back button", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		const wren = await asNewUser(3, root);
		await becomeXolacer(wren);
		const other = await openChat({ seeker, xolacer: wren });
		await say(xolacer, chat);
		await say(xolacer, chat);
		await say(wren, other);
		const badge = await seeker.t.query(api.chat.reads.badge, {
			except: chat.conversationId,
		});
		expect(badge.unread).toBe(1);
	});

	it.each([
		["has left", { state: "left" }],
		["may no longer read", { access: "none" }],
	] as const)("leaves out a chat the person %s", async (_, change) => {
		const chat = await openChat();
		await say(chat.xolacer, chat);
		expect(await badgeFor(chat.seeker)).toBe(1);
		await changeMember(chat, chat.seeker, change);
		expect(await badgeFor(chat.seeker)).toBe(0);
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
