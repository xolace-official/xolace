// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { openChat } from "../test/fixtures.helpers";
import type { SeededUser } from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";
import { blockMessage, messageById, releaseMessage } from "./core/delivery";
import { givePrivateCard } from "./core/timeline";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
// A sent message stays held until a test lets it through.
vi.mock("./moderation/check", async (original) => ({
	...(await original<typeof import("./moderation/check")>()),
	startCheck: () => Promise.resolve(),
}));

type Chat = Awaited<ReturnType<typeof openChat>>;
type ItemId = Id<"chat_items">;

let keys = 0;
async function write(
	who: SeededUser,
	{ conversationId }: Chat,
	text: string,
	more: { quoteOf?: ItemId; replaces?: ItemId } = {}
) {
	keys += 1;
	const { itemId } = await who.t.mutation(api.chat.messages.send, {
		clientId: `key-${keys}`,
		conversationId,
		text,
		...more,
	});
	return itemId;
}
const release = ({ root }: Chat, itemId: ItemId) =>
	root.run((ctx) => releaseMessage(ctx, itemId, Date.now()));
const block = ({ root }: Chat, itemId: ItemId) =>
	root.run((ctx) => blockMessage(ctx, itemId, "threat"));
const change = (
	{ root }: Chat,
	itemId: ItemId,
	fields: Partial<Doc<"chat_items">>
) => root.run((ctx) => ctx.db.patch("chat_items", itemId, fields));

async function say(
	who: SeededUser,
	chat: Chat,
	text: string,
	more: Parameters<typeof write>[3] = {}
) {
	const itemId = await write(who, chat, text, more);
	await release(chat, itemId);
	return itemId;
}

/** What this person's phone gets of the quote in one message. */
async function quoteIn(who: SeededUser, chat: Chat, itemId: ItemId) {
	const { page } = await who.t.query(api.chat.reads.items, {
		conversationId: chat.conversationId,
		paginationOpts: { cursor: null, numItems: 50 },
	});
	const reply = page.find((item) => item.itemId === itemId);
	if (!reply) {
		throw new Error("The reply isn't there");
	}
	return reply.quote;
}

/** A card for the seeker's eyes only, beside this message. */
const giveCard = ({ root, seeker }: Chat, itemId: ItemId) =>
	root.run(async (ctx) => {
		const beside = await messageById(ctx, itemId);
		if (!beside) {
			throw new Error("Nothing to put the card beside");
		}
		await givePrivateCard(ctx, {
			beside,
			card: { kind: "crisis_resources", resources: [] },
			fallbackText: "A card",
			now: Date.now(),
			to: seeker.profileId,
		});
		const cards = await ctx.db.query("chat_items").order("desc").take(1);
		return cards[0]?._id as ItemId;
	});

/** From here on this person sees only the newest item, and what comes after it. */
const joinsNow = ({ root }: Chat, who: SeededUser) =>
	root.run(async (ctx) => {
		const [newest] = await ctx.db.query("chat_items").order("desc").take(1);
		for (const member of await ctx.db.query("chat_members").take(10)) {
			if (newest && member.profileId === who.profileId) {
				await ctx.db.patch("chat_members", member._id, {
					joinedAtSeq: newest.seq,
				});
			}
		}
	});

beforeEach(() => {
	vi.useFakeTimers({ now: Date.UTC(2026, 11, 25, 12), toFake: ["Date"] });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

describe("a quote", () => {
	it("says what the original says, and whose it is, to each reader", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const original = await say(xolacer, chat, "How did it go?");
		const reply = await say(seeker, chat, "Well", { quoteOf: original });
		expect(await quoteIn(seeker, chat, reply)).toEqual({
			itemId: original,
			mine: false,
			text: "How did it go?",
		});
		expect(await quoteIn(xolacer, chat, reply)).toMatchObject({ mine: true });
		expect(await quoteIn(seeker, chat, original)).toBeUndefined();
	});

	/** By what the original is. What the seeker, who wrote the reply, still reads in it. */
	it.each<[string, string | null, (chat: Chat) => Promise<ItemId>]>([
		["held by the check", "Mine", (chat) => write(chat.seeker, chat, "Mine")],
		[
			"blocked by the check",
			"Mine",
			async (chat) => {
				const itemId = await write(chat.seeker, chat, "Mine");
				await block(chat, itemId);
				return itemId;
			},
		],
		[
			"deleted",
			null,
			async (chat) => {
				const itemId = await say(chat.xolacer, chat, "Taken back");
				await change(chat, itemId, { deletedAt: 1 });
				return itemId;
			},
		],
		[
			"removed by Xolace",
			null,
			async (chat) => {
				const itemId = await say(chat.xolacer, chat, "Removed");
				await change(chat, itemId, { hidden: { at: 1 } });
				return itemId;
			},
		],
		[
			"a card for the seeker's eyes only",
			null,
			async (chat) =>
				giveCard(chat, await say(chat.xolacer, chat, "Beside a card")),
		],
		[
			"from before the xolacer joined",
			"Early",
			async (chat) => {
				const itemId = await say(chat.seeker, chat, "Early");
				await say(chat.seeker, chat, "Later");
				await joinsNow(chat, chat.xolacer);
				return itemId;
			},
		],
		[
			"no longer there",
			null,
			async (chat) => {
				const itemId = await say(chat.xolacer, chat, "Gone");
				await chat.root.run((ctx) => ctx.db.delete("chat_items", itemId));
				return itemId;
			},
		],
	])(
		"is unavailable, with no reason, to who can't see one that is %s",
		async (_, toAuthor, original) => {
			const chat = await openChat();
			const quoteOf = await original(chat);
			const reply = await say(chat.seeker, chat, "About that");
			await change(chat, reply, { quoteOf });
			expect(await quoteIn(chat.xolacer, chat, reply)).toBeNull();
			expect((await quoteIn(chat.seeker, chat, reply))?.text ?? null).toBe(
				toAuthor
			);
		}
	);

	it("follows the original as it is let through, edited and deleted", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const original = await write(seeker, chat, "Frist");
		const reply = await say(seeker, chat, "And", { quoteOf: original });
		const read = async () => (await quoteIn(xolacer, chat, reply))?.text;
		expect(await read()).toBeUndefined();
		await release(chat, original);
		expect(await read()).toBe("Frist");
		await change(chat, original, { parts: [{ text: "First", type: "text" }] });
		expect(await read()).toBe("First");
		await change(chat, original, { deletedAt: 1 });
		expect(await read()).toBeUndefined();
	});

	it("stays on the edit sent in place of a blocked reply, but not on another's", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const original = await say(xolacer, chat, "How did it go?");
		const refused = await write(seeker, chat, "@me", { quoteOf: original });
		await block(chat, refused);
		const theirs = await write(xolacer, chat, "Hm", { replaces: refused });
		const edit = await write(seeker, chat, "Well", { replaces: refused });
		await release(chat, edit);
		expect(await quoteIn(xolacer, chat, theirs)).toBeUndefined();
		expect((await quoteIn(xolacer, chat, edit))?.itemId).toBe(original);
	});

	it.each([
		["deleted", { deletedAt: 1 }],
		["removed by Xolace", { hidden: { at: 1 } }],
	])(
		"is left off the edit of a blocked reply once its original is %s",
		async (_, fields) => {
			const chat = await openChat();
			const { seeker, xolacer } = chat;
			const original = await say(xolacer, chat, "How did it go?");
			const refused = await write(seeker, chat, "@me", { quoteOf: original });
			await block(chat, refused);
			await change(chat, original, fields);
			const edit = await say(seeker, chat, "Well", { replaces: refused });
			expect(await quoteIn(seeker, chat, edit)).toBeUndefined();
			expect(await quoteIn(xolacer, chat, edit)).toBeUndefined();
		}
	);

	it("shows the start of a long original, with no emoji cut in two", async () => {
		const chat = await openChat();
		const family = "👨‍👩‍👧‍👦";
		const original = await say(chat.xolacer, chat, family.repeat(400));
		const reply = await say(chat.seeker, chat, "Ha", { quoteOf: original });
		const { text = "" } = (await quoteIn(chat.seeker, chat, reply)) ?? {};
		expect(text.length).toBeLessThan(310);
		expect(text.replaceAll(family, "")).toBe("…");
	});
});

describe("the page around a message", () => {
	const around = (who: SeededUser, { conversationId }: Chat, itemId: ItemId) =>
		who.t.query(api.chat.reads.around, { conversationId, itemId });
	const timeline = async (who: SeededUser, { conversationId }: Chat) =>
		(
			await who.t.query(api.chat.reads.items, {
				conversationId,
				paginationOpts: { cursor: null, numItems: 200 },
			})
		).page;

	it("is that part of the timeline, with what only its reader sees in it", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const said: ItemId[] = [];
		for (let n = 0; n < 100; n++) {
			said.push(await say(n % 2 ? seeker : xolacer, chat, `${n}`));
			if (n % 10 === 5) {
				await giveCard(chat, said[n] as ItemId);
				await block(chat, await write(seeker, chat, `blocked ${n}`));
			}
		}
		await write(seeker, chat, "held");
		for (const who of [seeker, xolacer]) {
			const all = await timeline(who, chat);
			for (const [n, newer, older] of [
				[0, true, false],
				[50, true, true],
				[99, false, true],
			] as const) {
				const found = await around(who, chat, said[n] as ItemId);
				const page = found?.page ?? [];
				const from = all.findIndex((item) => item.itemId === page[0]?.itemId);
				expect(page).toEqual(all.slice(from, from + page.length));
				expect(page.some((item) => item.itemId === said[n])).toBe(true);
				expect(found).toMatchObject({ hasNewer: newer, hasOlder: older });
				expect([from === 0, from + page.length === all.length]).toEqual([
					!newer,
					!older,
				]);
			}
		}
	});

	it("is the same nothing for a message they can't see as for none at all", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		const early = await say(seeker, chat, "Early");
		const said = await say(seeker, chat, "Hi");
		await joinsNow(chat, xolacer);
		const held = await write(seeker, chat, "held");
		const blocked = await write(seeker, chat, "blocked");
		await block(chat, blocked);
		const card = await giveCard(chat, said);
		const gone = await write(seeker, chat, "gone");
		await root.run((ctx) => ctx.db.delete("chat_items", gone));
		for (const itemId of [early, held, blocked, card, gone]) {
			expect(await around(xolacer, chat, itemId)).toBeNull();
		}
		expect(await around(seeker, chat, held)).not.toBeNull();
	});
});
