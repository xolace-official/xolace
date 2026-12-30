// @vitest-environment edge-runtime
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { expectCode, openChat } from "../test/fixtures.helpers";
import { asAdmin, asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";
import { releaseMessage } from "./core/delivery";
import { drainReactions } from "./reactionTotals";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	profilePushDevices: async () => [],
	pushNotifications: { removeToken: async () => null },
}));

type Root = SeededUser["root"];
type ItemId = Id<"chat_items">;

/** Longer than the totals take to follow. */
const SOON = 15_000;

let keys = 0;
async function publish(root: Root, text = "The tent opens at six.") {
	keys += 1;
	const { itemId } = await asAdmin(9, root).mutation(
		api.admin.announcements.publish,
		{ clientId: `key-${keys}`, text }
	);
	return itemId;
}

const itemsOf = async (who: SeededUser) => {
	const conversationId = await conversationOf(who);
	const { page } = await who.t.query(api.chat.reads.items, {
		conversationId,
		paginationOpts: { cursor: null, numItems: 50 },
	});
	return page;
};

async function conversationOf(who: SeededUser) {
	const row = (await who.t.query(api.chat.reads.inbox, {})).find(
		({ kind }) => kind === "announcements"
	);
	if (!row) {
		throw new Error("Connect has no announcements row");
	}
	return row.conversationId;
}

async function react(who: SeededUser, itemId: ItemId, emoji: string | null) {
	const conversationId = await conversationOf(who);
	await who.t.mutation(api.chat.messages.react, {
		conversationId,
		emoji,
		itemId,
	});
}

/** The counts this person's phone shows under one, such as `["❤️ 2", "🙏 1 mine"]`. */
async function shownTo(who: SeededUser, itemId: ItemId) {
	const item = (await itemsOf(who)).find((one) => one.itemId === itemId);
	expect(item?.reactions).toBeUndefined();
	return (item?.counts?.shown ?? []).map(
		({ count, emoji, mine }) => `${emoji} ${count}${mine ? " mine" : ""}`
	);
}

/** Lets the totals catch up with every reaction so far. */
const settle = () => vi.advanceTimersByTimeAsync(SOON);

const rowsOf = (root: Root) =>
	root.run(async (ctx) => ({
		changes: await ctx.db.query("chat_reaction_changes").collect(),
		reactions: await ctx.db.query("chat_reactions").collect(),
		totals: await ctx.db.query("chat_reaction_totals").collect(),
	}));

/** Everyone a test needs, and one announcement. */
async function camp(people = 3) {
	const first = await asNewUser(1);
	const { root } = first;
	registerRateLimiter(root);
	const others: SeededUser[] = [];
	for (let n = 2; n <= people; n++) {
		others.push(await asNewUser(n, root));
	}
	return { all: [first, ...others], itemId: await publish(root), root };
}

beforeEach(() => {
	vi.useFakeTimers({ now: Date.UTC(2026, 11, 28, 12) });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

describe("a reaction to an announcement", () => {
	it("shows to whoever gave it at once, and to the others with the next totals", async () => {
		const { all, itemId } = await camp();
		const [ash, fern] = all as [SeededUser, SeededUser];
		await react(ash, itemId, "❤️");
		expect(await shownTo(ash, itemId)).toEqual(["❤️ 1 mine"]);
		expect(await shownTo(fern, itemId)).toEqual([]);
		await settle();
		expect(await shownTo(ash, itemId)).toEqual(["❤️ 1 mine"]);
		expect(await shownTo(fern, itemId)).toEqual(["❤️ 1"]);
	});

	it("is counted once for them, whatever they change before the totals follow", async () => {
		const { all, itemId, root } = await camp();
		const [ash, fern, wren] = all as [SeededUser, SeededUser, SeededUser];
		await react(fern, itemId, "❤️");
		await react(ash, itemId, "❤️");
		await settle();
		expect(await shownTo(ash, itemId)).toEqual(["❤️ 2 mine"]);

		await react(ash, itemId, "🙏");
		expect(await shownTo(ash, itemId)).toEqual(["❤️ 1", "🙏 1 mine"]);
		expect(await shownTo(fern, itemId)).toEqual(["❤️ 2 mine"]);
		await react(ash, itemId, null);
		expect(await shownTo(ash, itemId)).toEqual(["❤️ 1"]);
		await react(ash, itemId, "❤️");
		expect(await shownTo(ash, itemId)).toEqual(["❤️ 2 mine"]);
		await settle();
		expect(await shownTo(ash, itemId)).toEqual(["❤️ 2 mine"]);
		expect(await shownTo(wren, itemId)).toEqual(["❤️ 2"]);

		await react(ash, itemId, null);
		await react(fern, itemId, null);
		expect(await shownTo(ash, itemId)).toEqual(["❤️ 1"]);
		await settle();
		expect(await shownTo(wren, itemId)).toEqual([]);
		expect((await rowsOf(root)).reactions).toEqual([]);
	});

	it("moves nothing that the badge or Connect goes by, and the conversation once a rollup", async () => {
		const { all, itemId, root } = await camp();
		const conversationRevision = () =>
			root.run(
				async (ctx) =>
					(await ctx.db.query("chat_conversations").first())?.revision
			);
		const told = async () => [
			await all[0]?.t.query(api.chat.reads.badge, {}),
			await all[0]?.t.query(api.chat.reads.inbox, {}),
		];
		const before = await told();
		const revision = (await conversationRevision()) ?? 0;
		for (const who of all) {
			await react(who, itemId, "❤️");
		}
		expect(await conversationRevision()).toBe(revision);
		await settle();
		expect(await conversationRevision()).toBe(revision + 1);
		expect(await told()).toEqual(before);
	});

	it("asks for the totals once for all who react meanwhile, and again for the next", async () => {
		const { all, itemId, root } = await camp();
		const waiting = () =>
			root.run(
				async (ctx) =>
					(await ctx.db.system.query("_scheduled_functions").collect()).filter(
						({ name, state }) =>
							name.includes("reactionTotals") && state.kind === "pending"
					).length
			);
		for (const who of all) {
			await react(who, itemId, "❤️");
		}
		expect(await waiting()).toBe(1);
		await root.mutation(internal.chat.reactionTotals.sweep, {});
		expect(await waiting()).toBe(1);
		await settle();
		expect(await waiting()).toBe(0);
		await react(all[0] as SeededUser, itemId, "🙏");
		expect(await waiting()).toBe(1);
	});

	it("is counted by the rollup after, when it comes just before one", async () => {
		const { all, itemId } = await camp();
		const [ash, fern, wren] = all as [SeededUser, SeededUser, SeededUser];
		await react(ash, itemId, "❤️");
		await vi.advanceTimersByTimeAsync(9500);
		await react(fern, itemId, "❤️");
		await vi.advanceTimersByTimeAsync(1000);
		expect(await shownTo(wren, itemId)).toEqual(["❤️ 1"]);
		expect(await shownTo(fern, itemId)).toEqual(["❤️ 2 mine"]);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(await shownTo(wren, itemId)).toEqual(["❤️ 2"]);
	});

	it("is counted later when the rollup that should have done it never ran", async () => {
		const { all, itemId, root } = await camp();
		const [ash, fern] = all as [SeededUser, SeededUser];
		await react(ash, itemId, "❤️");
		await root.run(async (ctx) => {
			for (const { _id } of await ctx.db.system
				.query("_scheduled_functions")
				.collect()) {
				await ctx.scheduler.cancel(_id);
			}
		});
		await settle();
		expect(await shownTo(fern, itemId)).toEqual([]);
		await vi.advanceTimersByTimeAsync(5 * 60_000);
		await root.mutation(internal.chat.reactionTotals.sweep, {});
		await settle();
		expect(await shownTo(fern, itemId)).toEqual(["❤️ 1"]);
	});

	it("shows the most used first, their own always, and counts the rest together", async () => {
		const EMOJI = [..."😀😃😄😁😆😅😂🙂🙃😉😊😇"];
		const { all, itemId, root } = await camp(3);
		await root.run((ctx) =>
			ctx.db.insert("chat_reaction_totals", {
				counts: EMOJI.map((emoji, index) => ({
					count: 20 - index,
					emoji,
				})).reverse(),
				itemId,
				updatedAt: 0,
			})
		);
		const [ash] = all as [SeededUser];
		await react(ash, itemId, "🌱");
		const item = (await itemsOf(ash)).find((one) => one.itemId === itemId);
		expect(item?.counts?.shown.map(({ emoji }) => emoji)).toEqual([
			...EMOJI.slice(0, 9),
			"🌱",
		]);
		expect(item?.counts?.others).toBe(11 + 10 + 9);
	});
});

describe("who may react to an announcement", () => {
	it("nobody under a restriction, who can't take one back either, and is told so before", async () => {
		const { all, itemId, root } = await camp();
		const [ash] = all as [SeededUser];
		const conversationId = await conversationOf(ash);
		const canReact = async () =>
			(await ash.t.query(api.chat.reads.thread, { conversationId }))?.canReact;
		await react(ash, itemId, "❤️");
		expect(await canReact()).toBe(true);
		await root.run((ctx) =>
			ctx.db.insert("moderation_restrictions", {
				by: "staff",
				createdAt: 0,
				kind: "restrict",
				profileId: ash.profileId,
				until: Date.UTC(2027, 0, 1),
			})
		);
		expect(await canReact()).toBe(false);
		await expectCode(() => react(ash, itemId, "🙏"), "restricted");
		await expectCode(() => react(ash, itemId, null), "restricted");
		expect(await shownTo(ash, itemId)).toEqual(["❤️ 1 mine"]);
	});

	it("someone whose Xolacer blocked them, and whose chat is locked", async () => {
		const chat = await openChat();
		const { conversationId, root, seeker, xolacer } = chat;
		registerRateLimiter(root);
		const itemId = await publish(root);
		await xolacer.t.mutation(api.xolacers.lifecycle.block, { conversationId });
		await root.run((ctx) =>
			ctx.db.patch("chat_conversations", conversationId, { lock: { at: 0 } })
		);
		await react(seeker, itemId, "❤️");
		expect(await shownTo(seeker, itemId)).toEqual(["❤️ 1 mine"]);
	});

	it("takes one emoji, on something announced, at a person's own pace", async () => {
		const { all, itemId } = await camp();
		const [ash, fern] = all as [SeededUser, SeededUser];
		await expectCode(() => react(ash, itemId, "no"), "not_an_emoji");
		for (let n = 0; n < 60; n++) {
			await react(ash, itemId, n % 2 ? "🙏" : "❤️");
		}
		await expectCode(() => react(ash, itemId, null), "rate_limited");
		await react(fern, itemId, "❤️");
	});
});

describe("the reactions to an announcement", () => {
	const remove = (root: Root, itemId: ItemId) =>
		asAdmin(9, root).mutation(api.admin.announcements.remove, { itemId });
	const listed = async (root: Root) =>
		(
			await asAdmin(9, root).query(api.admin.announcements.list, {
				paginationOpts: { cursor: null, numItems: 5 },
			})
		).page.map(({ reactions }) => reactions);

	/** Rows as if this many others had just reacted. */
	const crowd = (
		{ all, itemId, root }: Awaited<ReturnType<typeof camp>>,
		size: number
	) =>
		root.run(async (ctx) => {
			const item = await ctx.db.get("chat_items", itemId);
			const profile = await ctx.db.get(
				"emotional_profiles",
				(all[0] as SeededUser).profileId
			);
			if (!(item && profile)) {
				throw new Error("There is no camp");
			}
			const { _creationTime, _id, ...fields } = profile;
			for (let n = 0; n < size; n++) {
				const profileId = await ctx.db.insert("emotional_profiles", fields);
				await ctx.db.insert("chat_reactions", {
					at: 0,
					conversationId: item.conversationId,
					emoji: "❤️",
					itemId,
					profileId,
				});
				await ctx.db.insert("chat_reaction_changes", { itemId, profileId });
			}
		});

	it("are counted all, more than one rollup takes, and staff see how many of each", async () => {
		const camped = await camp();
		const { all, itemId, root } = camped;
		await crowd(camped, 1200);
		await vi.advanceTimersByTimeAsync(5000);
		await root.mutation(internal.chat.reactionTotals.count, {});
		// The rest at once, not with the next rollup.
		await vi.advanceTimersByTimeAsync(100);
		expect(await listed(root)).toEqual([[{ count: 1200, emoji: "❤️" }]]);
		await react(all[0] as SeededUser, itemId, "🙏");
		await settle();
		expect(await listed(root)).toEqual([
			[
				{ count: 1200, emoji: "❤️" },
				{ count: 1, emoji: "🙏" },
			],
		]);
		expect((await rowsOf(root)).changes).toEqual([]);
	});

	it("go with it when it is deleted, more than one call takes, and what waits is dropped", async () => {
		const camped = await camp();
		const { all, itemId, root } = camped;
		await react(all[1] as SeededUser, itemId, "🌱");
		await settle();
		await react(all[1] as SeededUser, itemId, "🙏");
		await crowd(camped, 1200);
		await react(all[0] as SeededUser, itemId, "🙏");
		const conversationId = await conversationOf(all[0] as SeededUser);
		await publish(root, "Another");
		await remove(root, itemId);
		await settle();
		expect(await rowsOf(root)).toEqual({
			changes: [],
			reactions: [],
			totals: [],
		});
		await expectCode(
			() =>
				(all[0] as SeededUser).t.mutation(api.chat.messages.react, {
					conversationId,
					emoji: "❤️",
					itemId,
				}),
			"message_unavailable"
		);
	});

	it("wait for a call of their own when it is deleted, and show nowhere until then", async () => {
		const { all, itemId, root } = await camp();
		const [ash, fern] = all as [SeededUser, SeededUser];
		await react(ash, itemId, "🌱");
		await react(fern, itemId, "🌱");
		await settle();
		await react(fern, itemId, "🙏");
		const conversationId = await conversationOf(ash);
		await publish(root, "Another");
		await remove(root, itemId);
		// Reading them there would start the delete over with each reaction that comes meanwhile.
		const left = await rowsOf(root);
		expect(left.reactions).toHaveLength(2);
		expect(left.totals).toEqual([]);
		expect((await itemsOf(ash)).map((item) => item.itemId)).not.toContain(
			itemId
		);
		expect(await listed(root)).toEqual([[]]);
		await expectCode(
			() =>
				ash.t.mutation(api.chat.messages.react, {
					conversationId,
					emoji: null,
					itemId,
				}),
			"message_unavailable"
		);
		// A rollup comes first: the clock moves on, but nothing scheduled has run.
		vi.setSystemTime(Date.now() + SOON);
		await root.mutation(internal.chat.reactionTotals.count, {});
		const { changes, reactions, totals } = await rowsOf(root);
		expect(changes).toEqual([]);
		expect(reactions).toHaveLength(2);
		expect(totals).toEqual([]);
		await settle();
		expect((await rowsOf(root)).reactions).toEqual([]);
	});

	it("stay when it is edited", async () => {
		const { all, itemId, root } = await camp();
		await react(all[0] as SeededUser, itemId, "❤️");
		await settle();
		const [listing] = (
			await asAdmin(9, root).query(api.admin.announcements.list, {
				paginationOpts: { cursor: null, numItems: 5 },
			})
		).page;
		await asAdmin(9, root).mutation(api.admin.announcements.edit, {
			expectedVersion: listing?.version as number,
			itemId,
			text: "At seven",
		});
		expect(await shownTo(all[1] as SeededUser, itemId)).toEqual(["❤️ 1"]);
	});

	it("go from each when their account is deleted, counted or not, more than one batch too", async () => {
		const { all, itemId, root } = await camp();
		const [ash, fern] = all as [SeededUser, SeededUser];
		const second = await publish(root, "Second");
		const third = await publish(root, "Third");
		await react(ash, itemId, "❤️");
		await react(fern, itemId, "❤️");
		await react(ash, second, "🙏");
		await settle();
		await react(ash, second, "🌱");
		await react(ash, third, "🌱");
		// Reactions to more announcements than one batch of the job takes.
		await root.run(async (ctx) => {
			const item = await ctx.db.get("chat_items", itemId);
			if (!item) {
				throw new Error("There is no announcement");
			}
			const { _creationTime, _id, ...fields } = item;
			for (let n = 0; n < 150; n++) {
				const old = await ctx.db.insert("chat_items", fields);
				await ctx.db.insert("chat_reactions", {
					at: 0,
					conversationId: item.conversationId,
					emoji: "❤️",
					itemId: old,
					profileId: ash.profileId,
				});
				await ctx.db.insert("chat_reaction_totals", {
					counts: [{ count: 2, emoji: "❤️" }],
					itemId: old,
					updatedAt: 0,
				});
			}
		});
		await root.run((ctx) =>
			ctx.db.patch("users", ash.userId, { accountStatus: "purging" })
		);
		await root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: ash.userId,
		});
		await settle();
		await settle();
		const { changes, reactions, totals } = await rowsOf(root);
		expect(changes).toEqual([]);
		expect(reactions.map(({ profileId }) => profileId)).toEqual([
			fern.profileId,
		]);
		const countsOf = (id: ItemId) =>
			totals.find((one) => one.itemId === id)?.counts ?? [];
		expect(countsOf(itemId)).toEqual([{ count: 1, emoji: "❤️" }]);
		expect(countsOf(second)).toEqual([]);
		expect(countsOf(third)).toEqual([]);
		const old = totals.filter(
			(one) => ![itemId, second, third].includes(one.itemId)
		);
		expect(old).toHaveLength(150);
		expect(new Set(old.map(({ counts }) => counts[0]?.count))).toEqual(
			new Set([1])
		);
	});

	it("take off one that waits to be counted once, when older ones fill the job's first batch", async () => {
		const { all, itemId, root } = await camp();
		const [ash, fern] = all as [SeededUser, SeededUser];
		await react(ash, itemId, "🌱");
		await react(fern, itemId, "🌱");
		await react(fern, itemId, "🙏");
		await settle();
		await root.run(async (ctx) => {
			const item = await ctx.db.get("chat_items", itemId);
			const own = await ctx.db
				.query("chat_reactions")
				.withIndex("by_profile", (q) => q.eq("profileId", ash.profileId))
				.unique();
			if (!(item && own)) {
				throw new Error("Ash hasn't reacted");
			}
			const { _creationTime, _id, ...fields } = own;
			await ctx.db.delete("chat_reactions", _id);
			// Ash's older ones, under an announcement that is gone.
			const { _creationTime: _at, _id: _itemId, ...words } = item;
			const gone = await ctx.db.insert("chat_items", {
				...words,
				deletedAt: 0,
			});
			for (let n = 0; n < 150; n++) {
				await ctx.db.insert("chat_reactions", { ...fields, itemId: gone });
			}
			await ctx.db.insert("chat_reactions", fields);
		});
		// The totals have 🌱 1 (Ash) and 🙏 1 (Fern). Ash's change waits.
		await react(ash, itemId, "🙏");
		await root.run((ctx) =>
			ctx.db.patch("users", ash.userId, { accountStatus: "purging" })
		);
		await root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: ash.userId,
		});
		await settle();
		await settle();
		const { changes, totals } = await rowsOf(root);
		expect(changes).toEqual([]);
		expect(totals.find((one) => one.itemId === itemId)?.counts).toEqual([
			{ count: 1, emoji: "🙏" },
		]);
	});

	it("say nothing of whose they were from the moment an account goes, and are still counted", async () => {
		const { all, itemId, root } = await camp();
		const [ash, fern] = all as [SeededUser, SeededUser];
		const second = await publish(root, "Second");
		await react(ash, itemId, "❤️");
		await react(fern, itemId, "❤️");
		await settle();
		const revisions = () =>
			root.run(async (ctx) =>
				(await ctx.db.query("chat_conversations").collect()).map(
					({ revision }) => revision
				)
			);
		const before = await revisions();
		await root.run((ctx) => drainReactions(ctx, ash.profileId));
		// Everyone's thread is asked for again once it is counted, not for each that goes.
		expect(await revisions()).toEqual(before);
		await settle();
		expect(await shownTo(fern, itemId)).toEqual(["❤️ 1 mine"]);

		await react(fern, second, "🙏");
		await root.run((ctx) => drainReactions(ctx, fern.profileId));
		const { changes } = await rowsOf(root);
		expect(changes).toHaveLength(2);
		expect(changes.map(({ profileId }) => profileId)).toEqual([
			undefined,
			undefined,
		]);
	});

	it("are the only ones counted as an account goes, not those in its chats", async () => {
		const { conversationId, root, seeker, xolacer } = await openChat();
		registerRateLimiter(root);
		await publish(root);
		const { itemId } = await xolacer.t.mutation(api.chat.messages.send, {
			clientId: "m1",
			conversationId,
			text: "Hi",
		});
		await root.run((ctx) => releaseMessage(ctx, itemId, Date.now()));
		await root.run((ctx) =>
			ctx.db.insert("chat_reactions", {
				at: 0,
				conversationId,
				emoji: "❤️",
				itemId,
				profileId: seeker.profileId,
			})
		);
		await root.run((ctx) => drainReactions(ctx, seeker.profileId));
		expect(await rowsOf(root)).toEqual({
			changes: [],
			reactions: [],
			totals: [],
		});
	});
});
