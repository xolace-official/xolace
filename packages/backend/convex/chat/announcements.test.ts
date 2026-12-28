// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { expectCode, openChat } from "../test/fixtures.helpers";
import { asAdmin, asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";
import { releaseMessage } from "./core/delivery";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());

type Root = SeededUser["root"];

let keys = 0;
/** Staff publish one, under a key of its own. */
function publish(root: Root, text: string, title?: string) {
	keys += 1;
	return asAdmin(9, root).mutation(api.admin.announcements.publish, {
		clientId: `key-${keys}`,
		text,
		title,
	});
}

const inboxOf = ({ t }: SeededUser) => t.query(api.chat.reads.inbox, {});
const badgeOf = async ({ t }: SeededUser) =>
	(await t.query(api.chat.reads.badge, {})).unread;

/** Connect's row for the announcements. */
async function rowOf(who: SeededUser) {
	const row = (await inboxOf(who)).find(({ kind }) => kind === "announcements");
	if (!row) {
		throw new Error("Connect has no announcements row");
	}
	return row;
}

const everythingIn = (root: Root) =>
	root.run(async (ctx) => ({
		conversations: await ctx.db.query("chat_conversations").collect(),
		items: await ctx.db.query("chat_items").collect(),
		reactions: await ctx.db.query("chat_reactions").collect(),
		states: await ctx.db.query("chat_states").collect(),
		typing: await ctx.db.query("chat_typing").collect(),
	}));

/** The announcements as they read them, newest first. */
async function itemsOf(who: SeededUser) {
	const { conversationId } = await rowOf(who);
	const { page } = await who.t.query(api.chat.reads.items, {
		conversationId,
		paginationOpts: { cursor: null, numItems: 50 },
	});
	return page;
}

async function readThrough(
	who: SeededUser,
	itemId: Id<"chat_items"> | undefined
) {
	if (!itemId) {
		throw new Error("There is nothing to read through");
	}
	const { conversationId } = await rowOf(who);
	await who.t.mutation(api.chat.reads.markRead, {
		conversationId,
		throughItemId: itemId,
	});
}

const readAll = async (who: SeededUser) =>
	readThrough(who, (await itemsOf(who))[0]?.itemId);

beforeEach(() => {
	vi.useFakeTimers({ now: Date.UTC(2026, 11, 28, 12), toFake: ["Date"] });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

describe("an announcement", () => {
	it("reaches someone with no chats, whole and at once: nothing checks it first", async () => {
		const camper = await asNewUser(1);
		await publish(
			camper.root,
			"The tent opens at six.\nBring a mug.",
			"Tonight"
		);

		const row = await rowOf(camper);
		expect(row).toMatchObject({
			counterpart: null,
			lastItem: {
				parts: [{ text: "The tent opens at six.\nBring a mug.", type: "text" }],
				state: "released",
				title: "Tonight",
			},
			status: "open",
			unread: 1,
		});
		const { page } = await camper.t.query(api.chat.reads.items, {
			conversationId: row.conversationId,
			paginationOpts: { cursor: null, numItems: 10 },
		});
		expect(page).toEqual([row.lastItem]);
	});

	it("counts as unread for everyone, those who join later too, back to the very first", async () => {
		const camper = await asNewUser(1);
		expect(await badgeOf(camper)).toBe(0);
		expect(await inboxOf(camper)).toEqual([]);
		for (const text of ["One", "Two", "Three"]) {
			await publish(camper.root, text);
		}
		const later = await asNewUser(2, camper.root);
		for (const who of [camper, later]) {
			expect(await badgeOf(who)).toBe(3);
			expect((await rowOf(who)).unread).toBe(3);
		}
	});

	it("is read as they open the thread, by them alone, and the next one counts again", async () => {
		const camper = await asNewUser(1);
		const other = await asNewUser(2, camper.root);
		for (const text of ["One", "Two", "Three"]) {
			await publish(camper.root, text);
		}
		await readAll(camper);
		expect(await badgeOf(camper)).toBe(0);
		expect(await rowOf(camper)).toMatchObject({ unread: 0 });
		expect((await rowOf(camper)).readThrough).toBeUndefined();
		expect(await badgeOf(other)).toBe(3);

		await publish(camper.root, "Four");
		expect(await badgeOf(camper)).toBe(1);
		expect((await rowOf(camper)).unread).toBe(1);
	});

	it("is read as far as they got, and never less than before", async () => {
		const camper = await asNewUser(1);
		for (const text of ["One", "Two", "Three"]) {
			await publish(camper.root, text);
		}
		const [three, two, one] = await itemsOf(camper);
		await readThrough(camper, two?.itemId);
		expect(await badgeOf(camper)).toBe(1);
		await readThrough(camper, one?.itemId);
		expect(await badgeOf(camper)).toBe(1);
		await readThrough(camper, three?.itemId);
		expect(await badgeOf(camper)).toBe(0);
	});

	it("isn't read by an item from another conversation, nor under another account's name", async () => {
		const chat = await openChat();
		const { conversationId, root, seeker } = chat;
		await publish(root, "One");
		const { itemId } = await seeker.t.mutation(api.chat.messages.send, {
			clientId: "m1",
			conversationId,
			text: "Hi",
		});
		await root.run((ctx) => releaseMessage(ctx, itemId, Date.now()));
		await readThrough(seeker, itemId);
		expect((await rowOf(seeker)).unread).toBe(1);

		const [item] = await itemsOf(seeker);
		await expectCode(
			async () =>
				seeker.t.mutation(api.chat.reads.markRead, {
					clerkUserId: "someone_else",
					conversationId: (await rowOf(seeker)).conversationId,
					throughItemId: item?.itemId as Id<"chat_items">,
				}),
			"wrong_account"
		);
	});

	it("leaves one state row a person, however many of their phones open it at once", async () => {
		const camper = await asNewUser(1);
		await publish(camper.root, "One");
		await Promise.all([readAll(camper), readAll(camper)]);
		const states = await camper.root.run((ctx) =>
			ctx.db.query("chat_states").collect()
		);
		expect(states).toHaveLength(1);
	});

	it("tells the badge and Connect only of what was announced, not of all that moves the conversation", async () => {
		const camper = await asNewUser(1);
		await publish(camper.root, "One");
		const told = async () => [await badgeOf(camper), await inboxOf(camper)];
		const before = await told();
		const { conversationId } = await rowOf(camper);
		await camper.root.run((ctx) =>
			ctx.db.patch("chat_conversations", conversationId, { revision: 9 })
		);
		expect(await told()).toEqual(before);
		await publish(camper.root, "Two");
		expect((await rowOf(camper)).revision).toBe(10);
	});

	it("leaves the back button's number to the other chats while they read them", async () => {
		const camper = await asNewUser(1);
		await publish(camper.root, "One");
		const { conversationId } = await rowOf(camper);
		expect(
			await camper.t.query(api.chat.reads.badge, { except: conversationId })
		).toEqual({ unread: 0 });
	});
});

describe("the announcements' thread", () => {
	it("opens for anyone, to read and not to write", async () => {
		const camper = await asNewUser(1);
		await publish(camper.root, "One");
		const { conversationId, revision } = await rowOf(camper);
		expect(
			await camper.t.query(api.chat.reads.thread, { conversationId })
		).toEqual({
			composer: {
				state: "read_only",
				text: "You can read here, but not write.",
			},
			conversationId,
			counterpart: null,
			kind: "announcements",
			revision,
			role: "participant",
			status: "open",
		});
	});

	it.each([
		{ kind: "ban" },
		{ kind: "restrict", until: Date.UTC(2027, 0, 1) },
	] as const)(
		"opens the same with a $kind on them, and once they blocked their Xolacer",
		async (sanction) => {
			const chat = await openChat();
			const { root, seeker, xolacer } = chat;
			await publish(root, "One");
			await seeker.t.mutation(api.xolacers.lifecycle.block, {
				conversationId: chat.conversationId,
			});
			await root.run((ctx) =>
				ctx.db.insert("moderation_restrictions", {
					...sanction,
					by: "staff",
					createdAt: 0,
					profileId: seeker.profileId,
				})
			);
			for (const who of [seeker, xolacer]) {
				const { conversationId } = await rowOf(who);
				const thread = await who.t.query(api.chat.reads.thread, {
					conversationId,
				});
				expect(thread?.composer.state).toBe("read_only");
				expect(thread?.youBlocked).toBeUndefined();
				await readAll(who);
				expect((await rowOf(who)).unread).toBe(0);
			}
		}
	);

	it("lets no camper write in it, or do anything else that only a member can", async () => {
		const camper = await asNewUser(1);
		const { root, t } = camper;
		await publish(root, "One");
		const { conversationId, lastItem } = await rowOf(camper);
		const itemId = lastItem?.itemId as Id<"chat_items">;
		const on = { conversationId };
		const { lifecycle, ratings } = api.xolacers;
		const { messages, reads, states, typing } = api.chat;
		const before = await everythingIn(root);
		for (const attempt of [
			() => t.mutation(messages.send, { ...on, clientId: "c", text: "Hi" }),
			() => t.mutation(messages.edit, { ...on, itemId, text: "Hi" }),
			() => t.mutation(messages.remove, { ...on, itemId }),
			() => t.mutation(messages.react, { ...on, emoji: "❤️", itemId }),
			() => t.mutation(typing.set, { ...on, typedAt: Date.now() }),
			() => t.mutation(reads.markUnread, on),
			() => t.mutation(states.mute, { ...on, duration: "always" }),
			() => t.mutation(states.archive, on),
			() => t.mutation(states.unarchive, on),
			() => t.mutation(lifecycle.rest, on),
			() => t.mutation(lifecycle.pickBackUp, on),
			() => t.mutation(lifecycle.end, on),
			() => t.mutation(lifecycle.block, on),
		]) {
			await expectCode(attempt, "chat_not_found");
		}
		await expectCode(
			() => t.action(ratings.rateNow, { ...on, rating: 5 }),
			"not_rateable"
		);
		expect(await t.query(states.get, on)).toBeNull();
		expect(await t.query(typing.get, on)).toBeNull();
		expect(await everythingIn(root)).toEqual(before);
	});

	it("opens nobody else's chat to them", async () => {
		const { conversationId, root } = await openChat();
		await publish(root, "One");
		const outsider = await asNewUser(5, root);
		const { reads } = api.chat;
		expect(await outsider.t.query(reads.thread, { conversationId })).toBeNull();
		await expectCode(
			() =>
				outsider.t.query(reads.items, {
					conversationId,
					paginationOpts: { cursor: null, numItems: 10 },
				}),
			"chat_not_found"
		);
		const [item] = await itemsOf(outsider);
		await expectCode(
			() =>
				outsider.t.mutation(reads.markRead, {
					conversationId,
					throughItemId: item?.itemId as Id<"chat_items">,
				}),
			"chat_not_found"
		);
	});
});
