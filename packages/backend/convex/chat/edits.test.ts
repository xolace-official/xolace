// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { expectCode, openChat } from "../test/fixtures.helpers";
import type { SeededUser } from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";
import { fakeOpenai, NEVER, openai } from "./moderation/openai.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());

const NOW = Date.UTC(2026, 11, 25, 12);
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const CONTACT = "I'm @quiet.river";
type Chat = Awaited<ReturnType<typeof openChat>>;
type ItemId = Id<"chat_items">;

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

let keys = 0;
const send = async (who: SeededUser, chat: Chat, text: string) => {
	keys += 1;
	const { itemId } = await who.t.mutation(api.chat.messages.send, {
		clientId: `key-${keys}`,
		conversationId: chat.conversationId,
		text,
	});
	return itemId;
};
/** Sent, and through its check. */
const say = async (...message: Parameters<typeof send>) => {
	const itemId = await send(...message);
	await pass(5000);
	return itemId;
};
const edit = (
	who: SeededUser,
	{ conversationId }: Chat,
	itemId: ItemId,
	text: string
) => who.t.mutation(api.chat.messages.edit, { conversationId, itemId, text });

const remove = (who: SeededUser, { conversationId }: Chat, itemId: ItemId) =>
	who.t.mutation(api.chat.messages.remove, { conversationId, itemId });

const pageFor = async (who: SeededUser, { conversationId }: Chat) =>
	(
		await who.t.query(api.chat.reads.items, {
			conversationId,
			paginationOpts: { cursor: null, numItems: 50 },
		})
	).page;

/** What this person's thread says of a message, its edit included. */
async function readBy(who: SeededUser, chat: Chat, itemId: ItemId) {
	const item = (await pageFor(who, chat)).find((one) => one.itemId === itemId);
	return (
		item && {
			...(item.edit && {
				edit: {
					...(item.edit.blocked && { blocked: item.edit.blocked.reason }),
					text: item.edit.text,
				},
			}),
			...(item.edited && { edited: true }),
			text: item.fallbackText,
		}
	);
}

const rowFor = async (who: SeededUser) =>
	(await who.t.query(api.chat.reads.inbox, {}))[0];

/** All that the other person's phone asks for in this chat. */
const noticedBy = async (who: SeededUser, chat: Chat) => ({
	badge: await who.t.query(api.chat.reads.badge, {}),
	conversation: await chat.root.run((ctx) =>
		ctx.db.get("chat_conversations", chat.conversationId)
	),
	inbox: await rowFor(who),
	items: await pageFor(who, chat),
});

const heldIn = async ({ root }: Chat) =>
	(await root.run((ctx) => ctx.db.query("chat_removed_text").collect())).map(
		({ parts, reason }) => ({ reason, text: parts[0]?.text })
	);

/** As the author's phone is told of the edit that nobody else has. */
const openEditId = async (chat: Chat, itemId: ItemId) => {
	const page = await pageFor(chat.seeker, chat);
	const { edit: open } = page.find((item) => item.itemId === itemId) ?? {};
	if (!open) {
		throw new Error("It has no edit that is held or blocked");
	}
	return open.editId;
};

const blockTheSeeker = ({ root, seeker, xolacer }: Chat) =>
	root.run((ctx) =>
		ctx.db.insert("chat_blocks", {
			blockedProfileId: seeker.profileId,
			blockerProfileId: xolacer.profileId,
			createdAt: NOW,
		})
	);

beforeEach(() => {
	vi.useFakeTimers({ now: NOW });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	fakeOpenai();
	return () => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		vi.useRealTimers();
	};
});

describe("editing a message", () => {
	it("is checked first: until then only its author sees the new words", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const itemId = await say(seeker, chat, "Old");
		const before = await noticedBy(xolacer, chat);

		await edit(seeker, chat, itemId, "New");
		await pass(299);
		expect(await noticedBy(xolacer, chat)).toEqual(before);
		expect(await readBy(seeker, chat, itemId)).toEqual({
			edit: { text: "New" },
			text: "Old",
		});

		await pass(20);
		for (const who of [seeker, xolacer]) {
			expect(await readBy(who, chat, itemId)).toEqual({
				edited: true,
				text: "New",
			});
			expect((await rowFor(who))?.lastItem).toMatchObject({
				edited: true,
				fallbackText: "New",
			});
		}
		expect(await heldIn(chat)).toEqual([{ reason: "edited", text: "Old" }]);
	});

	it("tells of nothing new: not unread, not moved up, not back from the archive, not read again", async () => {
		const chat = await openChat();
		const { conversationId, root, seeker, xolacer } = chat;
		const itemId = await say(seeker, chat, "Old");
		await say(xolacer, chat, "A later one");
		await xolacer.t.mutation(api.chat.reads.markRead, {
			conversationId,
			throughItemId: itemId,
		});
		await xolacer.t.mutation(api.chat.states.archive, { conversationId });
		const kept = () =>
			root.run(async (ctx) => {
				const conversation = await ctx.db.get(
					"chat_conversations",
					conversationId
				);
				return {
					conversation: { ...conversation, revision: undefined },
					revision: conversation?.revision ?? 0,
					states: await ctx.db.query("chat_states").collect(),
				};
			});
		const before = await kept();
		await edit(seeker, chat, itemId, "New");
		await pass(5000);
		expect(await readBy(xolacer, chat, itemId)).toMatchObject({ text: "New" });
		const { revision, ...after } = await kept();
		expect(after).toEqual({
			conversation: before.conversation,
			states: before.states,
		});
		expect(revision).toBeGreaterThan(before.revision);
	});

	it("blocked: the others keep the old words and are told nothing, and its author learns why", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const itemId = await say(seeker, chat, "Old");
		const before = await noticedBy(xolacer, chat);
		await edit(seeker, chat, itemId, CONTACT);
		await pass(NEVER);
		expect(await noticedBy(xolacer, chat)).toEqual(before);
		expect(await readBy(seeker, chat, itemId)).toEqual({
			edit: { blocked: "contact_details", text: CONTACT },
			text: "Old",
		});
		expect(await heldIn(chat)).toEqual([]);

		await edit(seeker, chat, itemId, "New");
		await pass(5000);
		expect(await readBy(seeker, chat, itemId)).toEqual({
			edited: true,
			text: "New",
		});
		expect(
			JSON.stringify(
				await chat.root.run((ctx) => ctx.db.query("chat_edits").collect())
			)
		).not.toContain("quiet.river");
	});

	it.each([
		["fails", { status: 500 }],
		["never answers", { after: NEVER }],
		[
			"says too late that it does",
			{ after: 1600, answers: { contact_details: 0.86 } },
		],
	])(
		"that may share contact details, when the check %s: its author learns it wasn't checked, no report opens, and it can go when sent again",
		async (_, decisions) => {
			const chat = await openChat();
			const { seeker, xolacer } = chat;
			const itemId = await say(seeker, chat, "Old");
			const before = await noticedBy(xolacer, chat);
			const text = "I saw it on Instagram";
			const working = { ...openai.decisions };

			Object.assign(openai.decisions, decisions);
			await edit(seeker, chat, itemId, text);
			await pass(NEVER);
			expect(await readBy(seeker, chat, itemId)).toEqual({
				edit: { blocked: "contact_unchecked", text },
				text: "Old",
			});
			expect(await noticedBy(xolacer, chat)).toEqual(before);
			expect(
				await chat.root.run((ctx) =>
					ctx.db.query("moderation_reports").collect()
				)
			).toEqual([]);

			Object.assign(openai.decisions, working);
			await edit(seeker, chat, itemId, text);
			await pass(NEVER);
			expect(await readBy(xolacer, chat, itemId)).toEqual({
				edited: true,
				text,
			});
		}
	);

	it("goes by its own check, not by what the message's own had answered", async () => {
		const chat = await openChat();
		const itemId = await say(chat.seeker, chat, "Old");
		openai.moderation.after = 1200;
		await edit(chat.seeker, chat, itemId, "New");
		await pass(1100);
		expect(await readBy(chat.xolacer, chat, itemId)).toEqual({ text: "Old" });
		await pass(200);
		expect(await readBy(chat.xolacer, chat, itemId)).toMatchObject({
			text: "New",
		});
	});

	it("goes through at 1.5 s when no check answers, and late contact details don't take it back", async () => {
		const chat = await openChat();
		const itemId = await say(chat.seeker, chat, "Old");
		openai.decisions.after = 1600;
		openai.decisions.answers = { contact_details: 0.99 };
		await edit(chat.seeker, chat, itemId, "New");
		await pass(1499);
		expect(await readBy(chat.xolacer, chat, itemId)).toEqual({ text: "Old" });
		await pass(500);
		expect(await readBy(chat.xolacer, chat, itemId)).toEqual({
			edited: true,
			text: "New",
		});
		const verdicts = await chat.root.run((ctx) =>
			ctx.db.query("moderation_verdicts").collect()
		);
		expect(verdicts.at(-1)).toMatchObject({
			categories: ["contact_details"],
			decision: "none",
			late: true,
		});
		expect(verdicts.at(-1)?.editId).toBeDefined();
	});

	it("is decided by the cron when its jobs were lost", async () => {
		const chat = await openChat();
		const itemId = await say(chat.seeker, chat, "Old");
		await chat.root.run((ctx) =>
			ctx.db.insert("chat_edits", {
				conversationId: chat.conversationId,
				createdAt: Date.now(),
				itemId,
				open: true,
				parts: [{ text: "New", type: "text" }],
				profileId: chat.seeker.profileId,
				state: "pending",
			})
		);
		await pass(2 * MINUTE_MS);
		await chat.root.mutation(internal.chat.moderation.check.releaseStuck, {});
		expect(await readBy(chat.xolacer, chat, itemId)).toMatchObject({
			text: "New",
		});
	});

	it("shows in what quotes it, once it is let through", async () => {
		const chat = await openChat();
		const { conversationId, seeker, xolacer } = chat;
		const itemId = await say(seeker, chat, "Old");
		const { itemId: reply } = await xolacer.t.mutation(api.chat.messages.send, {
			clientId: "r",
			conversationId,
			quoteOf: itemId,
			text: "A reply",
		});
		await pass(5000);
		await edit(seeker, chat, itemId, "New");
		const quoted = async () =>
			(await pageFor(xolacer, chat)).find((one) => one.itemId === reply)?.quote
				?.text;
		expect(await quoted()).toBe("Old");
		await pass(5000);
		expect(await quoted()).toBe("New");
	});
});

describe("how long a message can be edited", () => {
	it("is 15 minutes from when the others got it, by the server's clock", async () => {
		const chat = await openChat();
		const { seeker } = chat;
		openai.decisions.after = NEVER;
		const itemId = await send(seeker, chat, "Old");
		// The fallback lets it through at 1.5 s.
		await pass(15 * MINUTE_MS + 1499);
		await edit(seeker, chat, itemId, "In time");
		await pass(1);
		await expectCode(
			() => edit(seeker, chat, itemId, "Too late"),
			"edit_too_late"
		);
	});

	it("doesn't stop them from giving up an edit that was blocked", async () => {
		const chat = await openChat();
		const { conversationId, seeker, xolacer } = chat;
		const itemId = await say(seeker, chat, "Old");
		await edit(seeker, chat, itemId, CONTACT);
		await pass(DAY_MS);
		await blockTheSeeker(chat);
		const before = await noticedBy(xolacer, chat);
		await seeker.t.mutation(api.chat.messages.dropEdit, {
			conversationId,
			editId: await openEditId(chat, itemId),
			itemId,
		});
		expect(await readBy(seeker, chat, itemId)).toEqual({ text: "Old" });
		expect(await noticedBy(xolacer, chat)).toEqual(before);
	});
});

describe("the words of an edit that never went out", () => {
	it.each<[string, (chat: Chat, itemId: ItemId) => Promise<unknown>]>([
		[
			"gives it up",
			async (chat, itemId) =>
				chat.seeker.t.mutation(api.chat.messages.dropEdit, {
					conversationId: chat.conversationId,
					editId: await openEditId(chat, itemId),
					itemId,
				}),
		],
		[
			"sends another in its place",
			(chat, itemId) => edit(chat.seeker, chat, itemId, "New"),
		],
		[
			"deletes the message",
			(chat, itemId) => remove(chat.seeker, chat, itemId),
		],
	])("are nowhere once its author %s", async (_, act) => {
		const chat = await openChat();
		const itemId = await say(chat.seeker, chat, "Old");
		await edit(chat.seeker, chat, itemId, CONTACT);
		await pass(NEVER);
		const stored = async () =>
			JSON.stringify(
				await chat.root.run(async (ctx) => [
					await ctx.db.query("chat_edits").collect(),
					await ctx.db.query("chat_items").collect(),
					await ctx.db.query("chat_removed_text").collect(),
					await ctx.db.query("moderation_verdicts").collect(),
				])
			);
		expect(await stored()).toContain(CONTACT);
		await act(chat, itemId);
		expect(await stored()).not.toContain(CONTACT);
	});
});

describe("what can't be edited", () => {
	it.each<[string, (chat: Chat, itemId: ItemId) => Promise<unknown>]>([
		["deleted", (chat, itemId) => remove(chat.seeker, chat, itemId)],
		[
			"removed by Xolace",
			({ root }, itemId) =>
				root.run((ctx) =>
					ctx.db.patch("chat_items", itemId, { hidden: { at: NOW } })
				),
		],
	])("a message that was %s", async (_, take) => {
		const chat = await openChat();
		const itemId = await say(chat.seeker, chat, "Old");
		await take(chat, itemId);
		await expectCode(
			() => edit(chat.seeker, chat, itemId, "New"),
			"message_unavailable"
		);
	});

	it("someone else's, one still being checked, and one that was blocked", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const theirs = await say(xolacer, chat, "Theirs");
		const blocked = await say(seeker, chat, CONTACT);
		const held = await send(seeker, chat, "Held");
		for (const itemId of [theirs, blocked, held]) {
			await expectCode(
				() => edit(seeker, chat, itemId, "New"),
				"message_unavailable"
			);
		}
	});

	it("one in a chat they can't send in: new words reach the other person", async () => {
		const chat = await openChat();
		const itemId = await say(chat.seeker, chat, "Old");
		await blockTheSeeker(chat);
		await expectCode(() => edit(chat.seeker, chat, itemId, "New"), "blocked");
	});

	it("into nothing, or into more than a message holds", async () => {
		const chat = await openChat();
		const itemId = await say(chat.seeker, chat, "Old");
		await expectCode(() => edit(chat.seeker, chat, itemId, " \u200b"), "empty");
		await expectCode(
			() => edit(chat.seeker, chat, itemId, "a".repeat(4001)),
			"too_long"
		);
	});
});

describe("two at once", () => {
	it("a second edit takes the place of one still held, whichever check answers last", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const itemId = await say(seeker, chat, "Old");
		openai.decisions.after = 1000;
		await edit(seeker, chat, itemId, "First");
		await pass(50);
		openai.decisions.after = 100;
		await edit(seeker, chat, itemId, "Second");
		await pass(200);
		expect(await readBy(xolacer, chat, itemId)).toMatchObject({
			text: "Second",
		});
		await pass(NEVER);
		expect(await readBy(xolacer, chat, itemId)).toMatchObject({
			text: "Second",
		});
		expect(await heldIn(chat)).toEqual([{ reason: "edited", text: "Old" }]);
	});

	it("giving one up leaves another alone that took its place, from their other phone", async () => {
		const chat = await openChat();
		const { conversationId, seeker, xolacer } = chat;
		const itemId = await say(seeker, chat, "Old");
		await edit(seeker, chat, itemId, CONTACT);
		await pass(NEVER);
		const blocked = await openEditId(chat, itemId);
		await edit(seeker, chat, itemId, "New");
		await seeker.t.mutation(api.chat.messages.dropEdit, {
			conversationId,
			editId: blocked,
			itemId,
		});
		await pass(5000);
		expect(await readBy(xolacer, chat, itemId)).toMatchObject({ text: "New" });
	});

	it("nothing deleted comes back with an edit that was still held", async () => {
		const chat = await openChat();
		const { seeker, xolacer } = chat;
		const itemId = await say(seeker, chat, "Old");
		await edit(seeker, chat, itemId, "New");
		await pass(50);
		await remove(seeker, chat, itemId);
		await pass(NEVER);
		const stored = await chat.root.run(async (ctx) => [
			await ctx.db.query("chat_items").collect(),
			await ctx.db.query("chat_edits").collect(),
		]);
		for (const text of ["Old", "New"]) {
			expect(JSON.stringify(stored)).not.toContain(text);
		}
		for (const who of [seeker, xolacer]) {
			expect(await readBy(who, chat, itemId)).toEqual({
				text: "This message was deleted",
			});
		}
	});

	it("an edit back to what the others have is none, and gives up the one still held", async () => {
		const chat = await openChat();
		const { seeker } = chat;
		const itemId = await say(seeker, chat, "Old");
		const asked = openai.requests.length;
		await edit(seeker, chat, itemId, "Old");
		await pass(5000);
		expect(openai.requests).toHaveLength(asked);
		expect(await readBy(seeker, chat, itemId)).toEqual({ text: "Old" });

		await edit(seeker, chat, itemId, "New");
		await edit(seeker, chat, itemId, "Old");
		await pass(NEVER);
		expect(await readBy(seeker, chat, itemId)).toEqual({ text: "Old" });
	});

	it("a phone that never heard its message was sent isn't told that other words were", async () => {
		const chat = await openChat();
		const { conversationId, seeker } = chat;
		const message = { clientId: "lost", conversationId, text: "Old" };
		const { itemId } = await seeker.t.mutation(api.chat.messages.send, message);
		await pass(5000);
		await edit(seeker, chat, itemId, "New");
		await pass(5000);
		expect(
			await seeker.t.mutation(api.chat.messages.send, message)
		).toMatchObject({ itemId });
	});
});
