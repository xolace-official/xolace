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
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		await publish(root, "One");
		const { itemId } = await xolacer.t.mutation(api.chat.messages.send, {
			clientId: "m1",
			conversationId: chat.conversationId,
			text: "Hi",
		});
		await root.run((ctx) => releaseMessage(ctx, itemId, Date.now()));
		const { conversationId } = await rowOf(seeker);
		expect(
			await seeker.t.query(api.chat.reads.badge, { except: conversationId })
		).toEqual({ unread: 1 });
		expect(await badgeOf(seeker)).toBe(2);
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
			canReact: true,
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

	it("opens the same with a restriction on them, and once they blocked their Xolacer", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		await publish(root, "One");
		await seeker.t.mutation(api.xolacers.lifecycle.block, {
			conversationId: chat.conversationId,
		});
		await root.run((ctx) =>
			ctx.db.insert("moderation_restrictions", {
				by: "staff",
				createdAt: 0,
				kind: "restrict",
				profileId: seeker.profileId,
				until: Date.UTC(2027, 0, 1),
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
	});

	it("goes with a ban, and is back once that is lifted", async () => {
		const camper = await asNewUser(1);
		const { root, t } = camper;
		await publish(root, "One");
		const before = await rowOf(camper);
		const { conversationId } = before;
		const ban = await root.run((ctx) =>
			ctx.db.insert("moderation_restrictions", {
				by: "staff",
				createdAt: 0,
				kind: "ban",
				profileId: camper.profileId,
			})
		);
		expect(await inboxOf(camper)).toEqual([]);
		expect(await badgeOf(camper)).toBe(0);
		expect(await t.query(api.chat.reads.thread, { conversationId })).toBeNull();
		await root.run((ctx) =>
			ctx.db.patch("moderation_restrictions", ban, { liftedAt: 1 })
		);
		expect(await rowOf(camper)).toEqual(before);
		expect(await itemsOf(camper)).toHaveLength(1);
	});

	it("lets no camper write in it, or do anything but react that only a member can", async () => {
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

describe("an announcement that is deleted", () => {
	const remove = (root: Root, itemId: Id<"chat_items"> | undefined) =>
		asAdmin(9, root).mutation(api.admin.announcements.remove, {
			itemId: itemId as Id<"chat_items">,
		});
	const textsOf = async (who: SeededUser) =>
		(await itemsOf(who)).map(({ parts }) => parts[0]?.text);

	/** Three announced, read through the second by one camper and not at all by another. */
	async function threeOf() {
		const camper = await asNewUser(1);
		const newcomer = await asNewUser(2, camper.root);
		for (const text of ["One", "Two", "Three"]) {
			await publish(camper.root, text);
		}
		const [three, two, one] = await itemsOf(camper);
		await readThrough(camper, two?.itemId);
		return { camper, newcomer, one, root: camper.root, three, two };
	}

	it.each([
		{ deleted: ["three"], left: ["Two", "One"], unread: [0, 2] },
		{ deleted: ["two"], left: ["Three", "One"], unread: [1, 2] },
		{ deleted: ["one"], left: ["Three", "Two"], unread: [1, 2] },
		{ deleted: ["three", "two"], left: ["One"], unread: [0, 1] },
		{ deleted: ["one", "three"], left: ["Two"], unread: [0, 1] },
	] as const)(
		"$deleted leaves nothing in its place, and takes off the badge what they hadn't read",
		async ({ deleted, left, unread }) => {
			const all = await threeOf();
			const { camper, newcomer, root } = all;
			for (const which of deleted) {
				await remove(root, all[which]?.itemId);
			}
			for (const [index, who] of [camper, newcomer].entries()) {
				expect(await textsOf(who)).toEqual(left);
				expect(await badgeOf(who)).toBe(unread[index]);
				expect(await rowOf(who)).toMatchObject({
					lastItem: { parts: [{ text: left[0] }] },
					unread: unread[index],
				});
			}
			await publish(root, "Four");
			expect(await badgeOf(camper)).toBe((unread[0] ?? 0) + 1);
			expect(await badgeOf(newcomer)).toBe((unread[1] ?? 0) + 1);
		}
	);

	it("was the only one: Connect has no row, until the next", async () => {
		const { camper, newcomer, one, root, three, two } = await threeOf();
		const { conversationId } = await rowOf(camper);
		for (const item of [two, three, one]) {
			await remove(root, item?.itemId);
		}
		for (const who of [camper, newcomer]) {
			expect(await badgeOf(who)).toBe(0);
			expect(await inboxOf(who)).toEqual([]);
			const thread = await who.t.query(api.chat.reads.thread, {
				conversationId,
			});
			expect(thread?.kind).toBe("announcements");
		}
		await publish(root, "Four");
		expect((await rowOf(camper)).conversationId).toBe(conversationId);
		expect(await badgeOf(camper)).toBe(1);
		expect(await badgeOf(newcomer)).toBe(1);
	});

	it("can be the one they are reading, which still counts as read", async () => {
		const { camper, root, three } = await threeOf();
		await remove(root, three?.itemId);
		await readThrough(camper, three?.itemId);
		await publish(root, "Four");
		expect(await badgeOf(camper)).toBe(1);
		const around = await camper.t.query(api.chat.reads.around, {
			conversationId: (await rowOf(camper)).conversationId,
			itemId: three?.itemId as Id<"chat_items">,
		});
		expect(around).toBeNull();
	});

	it("tells a saved copy, whichever it was", async () => {
		const { camper, one, root } = await threeOf();
		const { conversationId, revision } = await rowOf(camper);
		await remove(root, one?.itemId);
		const row = await rowOf(camper);
		expect(row.revision).toBeGreaterThan(revision);
		const thread = await camper.t.query(api.chat.reads.thread, {
			conversationId,
		});
		expect(thread?.revision).toBe(row.revision);
	});
});

describe("an announcement that is edited", () => {
	it("is the same one with new words: nothing is unread again, and nobody is told", async () => {
		const camper = await asNewUser(1);
		const { root } = camper;
		await publish(root, "One", "Tonight");
		await publish(root, "Two");
		await readAll(camper);
		const pushed = () =>
			root.run(async (ctx) =>
				(await ctx.db.system.query("_scheduled_functions").collect()).map(
					({ name }) => name
				)
			);
		const scheduled = await pushed();
		const [, before] = await itemsOf(camper);
		const { revision } = await rowOf(camper);
		const [, listed] = (
			await asAdmin(9, root).query(api.admin.announcements.list, {
				paginationOpts: { cursor: null, numItems: 5 },
			})
		).page;
		vi.setSystemTime(Date.now() + 60_000);
		await asAdmin(9, root).mutation(api.admin.announcements.edit, {
			expectedVersion: listed?.version as number,
			itemId: listed?.itemId as Id<"chat_items">,
			text: "One, at seven",
		});
		const [, after] = await itemsOf(camper);
		expect(after).toEqual({
			...before,
			edited: true,
			fallbackText: "One, at seven",
			parts: [{ text: "One, at seven", type: "text" }],
			title: undefined,
		});
		expect(await badgeOf(camper)).toBe(0);
		expect(await pushed()).toEqual(scheduled);
		const row = await rowOf(camper);
		expect(row).toMatchObject({
			lastItem: { parts: [{ text: "Two" }] },
			unread: 0,
		});
		expect(row.revision).toBeGreaterThan(revision);
	});
});
