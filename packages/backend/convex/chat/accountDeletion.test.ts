// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { seedWith, strangers } from "../test/asking.helpers";
import {
	beginDeleting,
	deleteAccounts,
	settle,
} from "../test/deletion.helpers";
import {
	allScheduledCalls,
	becomeXolacer,
	blockOnStream,
	expectCode,
	manyOf,
	openChat,
	pairWithLimits,
	READS,
	requestedPair,
} from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	pushNotificationsMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { drainChats } from "../xolacers/accountDeletion";
import { blockPair } from "../xolacers/moves";
import { carryOver } from "./backfill";
import { releaseMessage } from "./core/delivery";
import { holdText } from "./core/removedText";
import { givePrivateCard } from "./core/timeline";
import { drainReactions } from "./reactionTotals";

/**
 * What the other person keeps once someone's account is deleted with Chat v1 on (ADR 0016,
 * `docs/plan/chat-v1.md` §5.6). `erasure.test.ts` has what goes for both.
 */

const h = vi.hoisted(() => ({ failsIn: "", neverLeaves: "" }));
vi.mock("./core/departure", async (original) => {
	const real = await original<typeof import("./core/departure")>();
	return {
		...real,
		eraseSome: (...args: Parameters<typeof real.eraseSome>) => {
			if (args[1].conversationId === h.failsIn) {
				throw new Error("This chat fails");
			}
			return real.eraseSome(...args);
		},
		removeMember: (...args: Parameters<typeof real.removeMember>) => {
			if (args[1].profileId === h.neverLeaves) {
				throw new Error("They can't be taken out");
			}
			return real.removeMember(...args);
		},
	};
});
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../presence", () => ({ presentProfileIds: async () => new Set() }));
vi.mock("../revenuecat", () => revenuecatMock());
vi.mock("../lib/pushNotifications", (original) =>
	pushNotificationsMock(original)
);

type Chat = Awaited<ReturnType<typeof openChat>>;
type Side = "seeker" | "xolacer";

const DAY = 86_400_000;
const HOUR = 3_600_000;

let keys = 0;
const key = () => {
	keys += 1;
	return `key-${keys}`;
};
/** Sends a message, and lets it through unless told not to. */
async function say(
	who: SeededUser,
	{ conversationId, root }: Pick<Chat, "conversationId" | "root">,
	text: string,
	{ held = false, quoteOf }: { held?: boolean; quoteOf?: Id<"chat_items"> } = {}
) {
	const { itemId } = await who.t.mutation(api.chat.messages.send, {
		clientId: key(),
		conversationId,
		quoteOf,
		text,
	});
	if (!held) {
		await release(root, itemId);
	}
	return itemId;
}
const release = (root: Chat["root"], itemId: Id<"chat_items">) =>
	root.run((ctx) => releaseMessage(ctx, itemId, Date.now()));

const threadOf = (
	{ t }: SeededUser,
	{ conversationId }: Pick<Chat, "conversationId">
) => t.query(api.chat.reads.thread, { conversationId });
async function itemsOf({ t }: SeededUser, { conversationId }: Chat) {
	const { page } = await t.query(api.chat.reads.items, {
		conversationId,
		paginationOpts: { cursor: null, numItems: 50 },
	});
	return page.reverse();
}
/** The timeline without its cards, the oldest first, as each line reads. */
const linesOf = async (who: SeededUser, chat: Chat) =>
	(await itemsOf(who, chat))
		.filter(({ card }) => !card)
		.map(
			({ event, parts, removed }) =>
				event?.kind ?? removed ?? parts.map(({ text }) => text).join("")
		);
const rowIn = ({ requestId, root }: Pick<Chat, "requestId" | "root">) =>
	root.run((ctx) => ctx.db.get("xolacer_conversations", requestId));
/** Of their one chat. A phone's saved copy of it is brought up to date once this has moved. */
async function revisionFor({ t }: SeededUser) {
	const [row] = await t.query(api.chat.reads.inbox, {});
	return row?.revision ?? Number.NaN;
}
const heldIn = (root: Chat["root"]) =>
	root.run((ctx) => ctx.db.query("chat_removed_text").collect());
/** All of a table that is too long to be read at once here. */
async function allOf<Table extends "chat_items" | "chat_removed_text">(
	root: Chat["root"],
	table: Table
) {
	const rows: Doc<Table>[] = [];
	let cursor: string | null = null;
	while (cursor !== "done") {
		const page: { cursor: string; rows: Doc<Table>[] } = await root.run(
			async (ctx) => {
				const some = await ctx.db
					.query(table)
					.paginate({ cursor, numItems: 100 });
				return {
					cursor: some.isDone ? "done" : some.continueCursor,
					rows: some.page,
				};
			}
		);
		rows.push(...page.rows);
		({ cursor } = page);
	}
	return rows;
}
/** Another chat of this seeker's, with a new Xolacer. */
async function anotherChat({ root, seeker }: Chat, n: number) {
	const xolacer = await asNewUser(n, root);
	await becomeXolacer(xolacer);
	return await openChat({ seeker, xolacer });
}

beforeEach(() => {
	vi.useFakeTimers({ now: Date.UTC(2026, 11, 25, 12) });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
	h.failsIn = "";
	h.neverLeaves = "";
	return () => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
	};
});

describe.each<[Side, Side]>([
	["seeker", "xolacer"],
	["xolacer", "seeker"],
])("once the %s's account is deleted, the %s", (gone, stays) => {
	it("keeps the chat and their own messages, with nothing of the other but that they were there", async () => {
		const chat = await openChat();
		await say(chat[gone], chat, "Hello");
		await say(chat[stays], chat, "Hi there");
		const before = await threadOf(chat[stays], chat);

		await deleteAccounts(chat[gone]);

		expect(await linesOf(chat[stays], chat)).toEqual([
			"accepted",
			"deleted",
			"Hi there",
			"ended",
		]);
		const thread = await threadOf(chat[stays], chat);
		expect(thread).toMatchObject({
			composer: { state: "ended" },
			status: "closed",
		});
		expect(thread?.counterpart).toEqual({
			deleted: true,
			nameShown: "Deleted account",
		});
		expect(thread?.xolacerProfileId).toBeUndefined();
		expect(await chat[stays].t.query(api.chat.reads.inbox, {})).toMatchObject([
			{
				counterpart: { deleted: true, nameShown: "Deleted account" },
				lastItem: { event: { kind: "ended" } },
				status: "closed",
			},
		]);
		// Not what the chat called them, nor what the Xolacer's list did.
		const name = before?.counterpart?.nameShown ?? "none";
		const left = await chat.root.run(async (ctx) => [
			await ctx.db.query("chat_items").collect(),
			await ctx.db.query("chat_members").collect(),
			await ctx.db.query("chat_states").collect(),
			await ctx.db.query("chat_typing").collect(),
			await ctx.db.query("xolacer_conversations").collect(),
			await ctx.db.query("xolacer_profiles").collect(),
		]);
		expect(JSON.stringify(left)).not.toContain(name);
		expect((await rowIn(chat))?.camperTag === undefined).toBe(
			gone === "seeker"
		);
	});

	it("is told nothing of what was held, which is never let through", async () => {
		const told = async (withHeld: boolean) => {
			const chat = await openChat();
			const first = await say(chat[gone], chat, "Hello");
			const held: Id<"chat_items">[] = [];
			if (withHeld) {
				held.push(await say(chat[gone], chat, "Held", { held: true }));
				await chat[gone].t.mutation(api.chat.messages.edit, {
					conversationId: chat.conversationId,
					itemId: first,
					text: "Changed",
				});
			}
			await deleteAccounts(chat[gone]);
			for (const itemId of held) {
				await release(chat.root, itemId);
			}
			// Past when a check that never answers lets a message through.
			await vi.advanceTimersByTimeAsync(10_000);
			const items = await itemsOf(chat[stays], chat);
			const [row] = await chat[stays].t.query(api.chat.reads.inbox, {});
			return [
				items.map(({ event, ordinal, parts, removed, state }) => ({
					event,
					ordinal,
					parts,
					removed,
					state,
				})),
				[row?.revision, row?.unread, row?.markedUnread],
				(await threadOf(chat[stays], chat))?.composer,
			];
		};
		expect(await told(true)).toEqual(await told(false));
	});

	it("finds no quote, reaction, dot or read receipt of theirs", async () => {
		const chat = await openChat();
		const { conversationId } = chat;
		const theirs = await say(chat[gone], chat, "Quote me");
		const own = await say(chat[stays], chat, "As you said", {
			quoteOf: theirs,
		});
		for (const [who, itemId] of [
			[chat[gone], own],
			[chat[stays], theirs],
		] as const) {
			await who.t.mutation(api.chat.messages.react, {
				conversationId,
				emoji: "❤️",
				itemId,
			});
		}
		await chat[gone].t.mutation(api.chat.reads.markRead, {
			conversationId,
			throughItemId: own,
		});
		await chat[gone].t.mutation(api.chat.typing.set, {
			conversationId,
			typedAt: Date.now(),
		});
		const { t } = chat[stays];
		expect(await t.query(api.chat.typing.get, { conversationId })).toBeTruthy();
		expect(await threadOf(chat[stays], chat)).toHaveProperty(
			"theirReadOrdinal"
		);
		expect((await t.query(api.chat.reads.badge, {})).unread).toBe(1);

		await deleteAccounts(chat[gone]);

		const items = await itemsOf(chat[stays], chat);
		expect(items.find(({ itemId }) => itemId === own)?.quote).toBeNull();
		expect(items.flatMap(({ reactions = [] }) => reactions)).toEqual([]);
		const [row] = await t.query(api.chat.reads.inbox, {});
		expect(row).toMatchObject({ markedUnread: false, unread: 0 });
		expect((await t.query(api.chat.reads.badge, {})).unread).toBe(0);
		expect(
			(await threadOf(chat[stays], chat))?.theirReadOrdinal
		).toBeUndefined();
		// Nor is any of it kept unseen.
		expect(
			await chat.root.run(async (ctx) => [
				...(await ctx.db.query("chat_reactions").collect()),
				...(await ctx.db.query("chat_receipts").collect()),
				...(await ctx.db.query("chat_typing").collect()),
			])
		).toEqual([]);
	});

	it("has a saved copy with their words in it brought up to date", async () => {
		const chat = await openChat();
		const { conversationId, requestId, root } = chat;
		await say(chat[gone], chat, "Hello");
		await chat[gone].t.mutation(api.chat.messages.react, {
			conversationId,
			emoji: "❤️",
			itemId: await say(chat[stays], chat, "Hi there"),
		});
		vi.useFakeTimers({ now: Date.now() });
		const { profileId } = chat[gone];
		await root.mutation(internal.xolacers.accountDeletion.leave, {
			chatId: requestId,
			profileId,
		});
		// A phone saves it here: the chat has ended, and what they wrote is still in it.
		const saved = await revisionFor(chat[stays]);
		expect(await linesOf(chat[stays], chat)).toContain("Hello");
		await settle();
		const items = await itemsOf(chat[stays], chat);
		expect(items.some(({ removed }) => removed === "deleted")).toBe(true);
		expect(items.flatMap(({ reactions = [] }) => reactions)).toEqual([]);
		expect(await revisionFor(chat[stays])).toBeGreaterThan(saved);
	});

	it("has a saved copy brought up to date when a reaction of theirs goes with the account", async () => {
		const chat = await openChat();
		const other = await say(chat[stays], chat, "Hi there");
		await chat[gone].t.mutation(api.chat.messages.react, {
			conversationId: chat.conversationId,
			emoji: "❤️",
			itemId: other,
		});
		const saved = await revisionFor(chat[stays]);
		const { profileId } = chat[gone];
		await chat.root.run((ctx) => drainReactions(ctx, profileId));
		const items = await itemsOf(chat[stays], chat);
		expect(items.flatMap(({ reactions = [] }) => reactions)).toEqual([]);
		expect(await revisionFor(chat[stays])).toBeGreaterThan(saved);
	});

	it("has the saved copy of a chat that was over brought up to date, though they wrote nothing in it", async () => {
		const chat = await openChat();
		const { conversationId } = chat;
		await chat[gone].t.mutation(api.chat.messages.react, {
			conversationId,
			emoji: "❤️",
			itemId: await say(chat[stays], chat, "Hi there"),
		});
		await chat.xolacer.t.mutation(api.xolacers.lifecycle.end, {
			conversationId,
		});
		const saved = await revisionFor(chat[stays]);
		await deleteAccounts(chat[gone]);
		expect(await revisionFor(chat[stays])).toBeGreaterThan(saved);
	});

	it("isn't told twice that a chat ended", async () => {
		const chat = await openChat();
		await chat.xolacer.t.mutation(api.xolacers.lifecycle.end, {
			conversationId: chat.conversationId,
		});
		await deleteAccounts(chat[gone]);
		expect(await linesOf(chat[stays], chat)).toEqual(["accepted", "ended"]);
	});

	it("can go through all that a chat offers, and nothing breaks", async () => {
		const chat = await openChat();
		const { conversationId, root } = chat;
		const theirs = await say(chat[gone], chat, "Hello");
		await deleteAccounts(chat[gone]);
		const { t } = chat[stays];
		await t.mutation(api.chat.states.archive, { conversationId });
		expect(await t.query(api.chat.reads.archivedCount, {})).toEqual({
			count: 1,
		});
		await t.mutation(api.chat.states.unarchive, { conversationId });
		await t.mutation(api.chat.states.mute, {
			conversationId,
			duration: "hour",
		});
		await t.mutation(api.chat.reads.markUnread, { conversationId });
		expect(
			await t.query(api.chat.reads.around, { conversationId, itemId: theirs })
		).not.toBeNull();
		expect(await t.query(api.chat.typing.get, { conversationId })).toBeNull();
		await expectCode(
			() =>
				t.mutation(api.chat.messages.send, {
					clientId: key(),
					conversationId,
					text: "Are you there?",
				}),
			"ended"
		);
		// A phone that hasn't heard yet still has the button.
		await t.mutation(api.xolacers.lifecycle.block, { conversationId });
		expect(
			await root.run((ctx) => ctx.db.query("chat_blocks").collect())
		).toEqual([]);
		expect(await rowIn(chat)).toMatchObject({
			closedReason: "account_deleted",
		});
	});

	it("can report what they sent while that is held, and them for as long", async () => {
		const chat = await openChat();
		const { conversationId, root } = chat;
		const itemId = await say(chat[gone], chat, "Something cruel");
		await deleteAccounts(chat[gone]);
		const report = { alsoBlock: true, conversationId, reason: "harassment" };
		const { t } = chat[stays];
		const reportThem = () =>
			t.action(api.chat.reports.reportPerson, {
				...report,
				clientId: key(),
				reason: "harassment",
			});
		expect(
			await t.action(api.chat.reports.reportItem, {
				...report,
				clientId: key(),
				itemId,
				reason: "harassment",
			})
		).toEqual({ blocked: false });
		const [snapshot] = await root.run((ctx) =>
			ctx.db.query("moderation_snapshots").collect()
		);
		expect(snapshot?.items).toMatchObject([
			{ by: { name: "Deleted account" }, text: "Something cruel" },
		]);
		vi.setSystemTime(Date.now() + 30 * DAY - 2000);
		await reportThem();
		vi.setSystemTime(Date.now() + 2000);
		await expectCode(reportThem, "not_reportable");
	});
});

describe("what the deleted one wrote", () => {
	it("is held for staff, as any deleted message", async () => {
		const chat = await openChat();
		const itemId = await say(chat.seeker, chat, "Hello");
		await say(chat.seeker, chat, "Held", { held: true });
		await say(chat.xolacer, chat, "Hi there");
		await chat.seeker.t.mutation(api.chat.messages.edit, {
			conversationId: chat.conversationId,
			itemId,
			text: "Never went out",
		});
		await deleteAccounts(chat.seeker);
		const held = await heldIn(chat.root);
		expect(
			held
				.map(({ parts: [part], purgeAfter, reason, removedAt }) => [
					part && "text" in part && part.text,
					reason,
					(purgeAfter - removedAt) / DAY,
				])
				.sort()
		).toEqual([
			["Held", "account_deleted", 30],
			["Hello", "account_deleted", 30],
		]);
		const { edits, waiting } = await chat.root.run(async (ctx) => ({
			edits: await ctx.db.query("chat_edits").collect(),
			waiting: await ctx.db
				.query("chat_items")
				.filter((q) => q.eq(q.field("state"), "pending"))
				.collect(),
		}));
		expect(edits).toMatchObject([{ parts: [], state: "dropped" }]);
		expect(waiting).toEqual([]);
	});

	it("takes the cards that only they had", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		const beside = await say(seeker, chat, "Hello");
		await root.run(async (ctx) => {
			const item = await ctx.db.get("chat_items", beside);
			if (!item) {
				throw new Error("The message is gone");
			}
			for (const { profileId } of [seeker, xolacer]) {
				await givePrivateCard(ctx, {
					beside: item,
					card: { kind: "crisis_resources", resources: [] },
					fallbackText: "A card",
					now: Date.now(),
					to: profileId,
				});
			}
		});
		await deleteAccounts(seeker);
		const cards = await root.run((ctx) =>
			ctx.db
				.query("chat_items")
				.filter((q) => q.neq(q.field("audience"), undefined))
				.collect()
		);
		expect(cards.map(({ audience }) => audience)).toEqual([xolacer.profileId]);
	});
});

describe("a request, once an account is deleted", () => {
	const answersTo = async ({ t }: SeededUser) =>
		await t.query(api.xolacers.requests.requests, {});
	/** A request in a chat they had already, which rests until it is answered. */
	async function askedAgain() {
		const { seeker, xolacer } = await strangers();
		const chat = await openChat({ seeker, xolacer });
		await xolacer.t.mutation(api.xolacers.lifecycle.rest, {
			conversationId: chat.conversationId,
		});
		await seeker.t.action(api.xolacers.requests.requestNow, {
			xolacerProfileId: xolacer.profileId,
		});
		return chat;
	}

	it.each<[string, Side, string[]]>([
		["stays hidden from a seeker who had blocked them", "seeker", []],
		["is still there where the Xolacer blocked", "xolacer", ["declined"]],
	])("that got its answer %s", async (_, blocker, answers) => {
		const first = await requestedPair();
		const again = await askedAgain();
		for (const chat of [first, again]) {
			const { requestId, seeker, xolacer } = chat;
			await xolacer.t.mutation(api.xolacers.requests.decline, { requestId });
			await chat.root.run((ctx) =>
				blockPair(ctx, {
					blocked: chat[blocker === "seeker" ? "xolacer" : "seeker"].profileId,
					blocker: chat[blocker].profileId,
					now: Date.now(),
				})
			);
			await deleteAccounts(xolacer);
			expect(
				(await answersTo(seeker)).answered.map(({ answer }) => answer)
			).toEqual(answers);
		}
	});

	it("stays hidden where the Xolacer has more chats than one step takes", async () => {
		const { seeker, xolacer } = await strangers();
		await seedWith(xolacer, "xolacerProfileId", 150, { status: "closed" });
		await seeker.root.run(async (ctx) => {
			await ctx.db.insert("xolacer_conversations", {
				closedReason: "blocked",
				requestedAt: Date.now(),
				status: "closed",
				unseenAnswer: "declined",
				userProfileId: seeker.profileId,
				xolacerProfileId: xolacer.profileId,
			});
			await ctx.db.insert("chat_blocks", {
				blockedProfileId: xolacer.profileId,
				blockerProfileId: seeker.profileId,
				createdAt: 0,
			});
		});
		await deleteAccounts(xolacer);
		expect((await answersTo(seeker)).answered).toEqual([]);
	});

	it.each<[string, boolean]>([
		["", false],
		[", also after the Xolacer blocked them", true],
	])(
		"stays hidden where the seeker blocks once the deletion has begun%s",
		async (_, blockedFirst) => {
			for (const chat of [await requestedPair(), await askedAgain()]) {
				const { requestId, root, seeker, xolacer } = chat;
				const block = (blocker: SeededUser, blocked: SeededUser) =>
					root.run((ctx) =>
						blockPair(ctx, {
							blocked: blocked.profileId,
							blocker: blocker.profileId,
							now: Date.now(),
						})
					);
				await xolacer.t.mutation(api.xolacers.requests.decline, { requestId });
				if (blockedFirst) {
					await block(xolacer, seeker);
				}
				vi.useFakeTimers({ now: Date.now() });
				await root.run((ctx) => drainChats(ctx, xolacer.profileId));
				expect((await answersTo(seeker)).answered).toHaveLength(1);
				await block(seeker, xolacer);
				await deleteAccounts(xolacer);
				expect((await answersTo(seeker)).answered).toEqual([]);
			}
		}
	);

	it("can't be accepted once its seeker's deletion has come to it, though they are back", async () => {
		const { requestId, root, seeker, xolacer } = await askedAgain();
		vi.useFakeTimers({ now: Date.now() });
		// Its job hasn't run: the request still waits.
		await root.run((ctx) => drainChats(ctx, seeker.profileId));
		expect(await rowIn({ requestId, root })).toMatchObject({
			status: "requested",
		});
		await expectCode(
			() => xolacer.t.mutation(api.xolacers.requests.accept, { requestId }),
			"chat_request_gone"
		);
	});

	it("is answered at once in a chat they had, whatever becomes of the switch", async () => {
		const { root, seeker, xolacer } = await askedAgain();
		vi.useFakeTimers({ now: Date.now() });
		await root.run((ctx) => drainChats(ctx, xolacer.profileId));
		const told = { answered: [{ answer: "declined" }], outgoing: [] };
		expect(await answersTo(seeker)).toMatchObject(told);
		vi.stubEnv("CHAT_V1_LIVE", "false");
		await settle();
		vi.stubEnv("CHAT_V1_LIVE", "true");
		expect(await answersTo(seeker)).toMatchObject(told);
	});

	it.each([
		["declined", 0],
		["expired", 48 * HOUR],
	])("to a Xolacer reads as %s, with nobody to open", async (answer, after) => {
		const { requestId, root, seeker, xolacer } = await requestedPair();
		vi.setSystemTime(Date.now() + after);
		await deleteAccounts(xolacer);
		expect(await answersTo(seeker)).toEqual({
			answered: [
				{
					answer,
					canOpen: false,
					deleted: true,
					name: "Deleted account",
					requestId,
					shown: false,
					xolacerProfileId: xolacer.profileId,
				},
			],
			incoming: [],
			outgoing: [],
		});
		await seeker.t.mutation(api.xolacers.requests.answerSeen, { requestId });
		expect((await answersTo(seeker)).answered).toEqual([]);
		// And goes with the seeker's account.
		await deleteAccounts(seeker);
		expect(await rowIn({ requestId, root })).toBeNull();
	});

	it("that was answered before still reads that way", async () => {
		const { requestId, seeker, xolacer } = await requestedPair();
		await xolacer.t.mutation(api.xolacers.requests.decline, { requestId });
		await deleteAccounts(xolacer);
		expect((await answersTo(seeker)).answered).toMatchObject([
			{ answer: "declined", deleted: true },
		]);
	});

	it("can be made again to someone who was back in time", async () => {
		const { seeker, xolacer } = await strangers();
		const ask = () =>
			seeker.t.action(api.xolacers.requests.requestNow, {
				xolacerProfileId: xolacer.profileId,
			});
		await ask();
		await seeker.root.run((ctx) => drainChats(ctx, xolacer.profileId));
		expect((await answersTo(seeker)).answered).toMatchObject([
			{ canOpen: false, deleted: true },
		]);
		vi.setSystemTime(Date.now() + 2 * DAY);
		await ask();
		expect((await answersTo(seeker)).outgoing).toHaveLength(1);
		expect((await answersTo(xolacer)).incoming).toHaveLength(1);
	});

	it("from a seeker is gone, and can't be answered", async () => {
		const { requestId, root, seeker, xolacer } = await requestedPair();
		await deleteAccounts(seeker);
		expect((await answersTo(xolacer)).incoming).toEqual([]);
		await expectCode(
			() => xolacer.t.mutation(api.xolacers.requests.accept, { requestId }),
			"chat_request_gone"
		);
		expect(await rowIn({ requestId, root })).toBeNull();
	});
});

describe("the deletion", () => {
	it("goes through a chat with more in it than one transaction reads", async () => {
		const pair = await pairWithLimits();
		const chat = await openChat(pair);
		const { conversationId, root, seeker, xolacer } = chat;
		await manyOf<"chat_items">(root, "chat_items", (n) => ({
			author: { kind: "member", profileId: seeker.profileId },
			authorProfileId: seeker.profileId,
			clientId: `many-${n}`,
			conversationId,
			createdAt: Date.now(),
			ordinal: n + 1,
			parts: [{ text: `Message ${n}`, type: "text" }],
			releasedAt: Date.now(),
			schemaVersion: 1,
			seq: n + 100,
			state: "released",
			type: "message",
		}));
		await deleteAccounts(seeker);
		const items = await allOf(root, "chat_items");
		expect(items.filter(({ parts }) => parts.length > 0)).toEqual([]);
		expect(await allOf(root, "chat_removed_text")).toHaveLength(
			READS.documentsRead + 1
		);
		expect((await rowIn(chat))?.erasingSince).toBeUndefined();
		expect((await threadOf(xolacer, chat))?.status).toBe("closed");
	});

	/** The longest messages, and more of them than Convex reads or deletes at once. */
	const fill = async ({ conversationId, root, seeker }: Chat) => {
		const text = "a".repeat(100_000);
		for (let n = 0; n < 60; n += 1) {
			await root.run(async (ctx) => {
				const itemId = await ctx.db.insert("chat_items", {
					author: { kind: "member", profileId: seeker.profileId },
					authorProfileId: seeker.profileId,
					clientId: `long-${n}`,
					conversationId,
					createdAt: Date.now(),
					ordinal: n + 1,
					parts: [{ text, type: "text" }],
					releasedAt: Date.now(),
					schemaVersion: 1,
					seq: n + 100,
					state: "released",
					type: "message",
				});
				const item = await ctx.db.get("chat_items", itemId);
				if (item) {
					await holdText(ctx, item, { now: Date.now(), reason: "edited" });
				}
			});
		}
	};
	const nothingLeft = async ({ root }: Pick<Chat, "root">) => {
		expect(await allOf(root, "chat_items")).toEqual([]);
		expect(await allOf(root, "chat_removed_text")).toEqual([]);
		expect(
			await root.run((ctx) => ctx.db.query("xolacer_conversations").collect())
		).toEqual([]);
	};

	it("goes through several chats of very long messages with the switch off", async () => {
		const chat = await openChat(await pairWithLimits({}));
		const chats = [
			chat,
			await anotherChat(chat, 3),
			await anotherChat(chat, 4),
		];
		for (const one of chats) {
			await fill(one);
		}
		vi.stubEnv("CHAT_V1_LIVE", "false");
		await deleteAccounts(chat.seeker);
		await nothingLeft(chat);
	});

	it("goes through a chat of very long messages that both have left", async () => {
		const chat = await openChat(await pairWithLimits({}));
		await fill(chat);
		await deleteAccounts(chat.seeker, chat.xolacer);
		await nothingLeft(chat);
	});

	/** What the check said of a chat's messages on Stream. */
	const checkedOnStream = (
		root: Chat["root"],
		conversationId: Id<"xolacer_conversations">,
		count: number
	) =>
		root.run(async (ctx) => {
			for (let n = 0; n < count; n += 1) {
				await ctx.db.insert("chat_moderation_events", {
					categories: [],
					confidence: 1,
					conversationId,
					createdAt: 0,
					level: "none",
					modelVersion: "m",
					senderRole: "user",
					streamMessageId: `${n}`,
				});
			}
		});

	it("takes a request that began to go, though the switch comes on half way", async () => {
		const chat = await requestedPair();
		await checkedOnStream(chat.root, chat.requestId, 150);
		vi.stubEnv("CHAT_V1_LIVE", "false");
		await chat.root.run((ctx) => drainChats(ctx, chat.xolacer.profileId));
		expect(await rowIn(chat)).not.toBeNull();
		vi.stubEnv("CHAT_V1_LIVE", "true");
		await deleteAccounts(chat.xolacer);
		expect(await rowIn(chat)).toBeNull();
	});

	it("goes through many chats from Stream, each with much that the check said", async () => {
		const { seeker } = await pairWithLimits({ documentsRead: 6000 });
		const { root } = seeker;
		for (const side of ["userProfileId", "xolacerProfileId"] as const) {
			await seedWith(seeker, side, 40, { status: "closed" });
		}
		const chats = await root.run((ctx) =>
			ctx.db.query("xolacer_conversations").collect()
		);
		for (const { _id } of chats) {
			await checkedOnStream(root, _id, 100);
		}
		vi.stubEnv("CHAT_V1_LIVE", "false");
		await deleteAccounts(seeker);
		await nothingLeft({ root });
		expect(
			await root.run((ctx) => ctx.db.query("chat_moderation_events").first())
		).toBeNull();
	});

	it("goes through more chats than one step takes", async () => {
		const chat = await openChat();
		const { root, xolacer } = chat;
		await seedWith(xolacer, "xolacerProfileId", 150, { status: "requested" });
		await deleteAccounts(xolacer);
		const rows = await root.run((ctx) =>
			ctx.db.query("xolacer_conversations").collect()
		);
		expect(rows).toHaveLength(151);
		expect(rows.every(({ status }) => status === "closed")).toBe(true);
	});

	it("finishes with the account and the other chats when one chat fails, and with that one later", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		const other = await anotherChat(chat, 3);
		await say(seeker, chat, "Hello");
		await say(seeker, other, "Hello too");
		h.failsIn = chat.conversationId;
		await deleteAccounts(seeker);
		expect(
			await root.run((ctx) => ctx.db.get("users", seeker.userId))
		).toBeNull();
		expect(await linesOf(other.xolacer, other)).toEqual([
			"accepted",
			"deleted",
			"ended",
		]);
		// Ended all the same, so nothing can come of it in between.
		expect((await threadOf(xolacer, chat))?.status).toBe("closed");
		expect(await linesOf(xolacer, chat)).toContain("Hello");

		const resume = async () => {
			await root.mutation(internal.xolacers.accountDeletion.resume, {});
			await settle();
		};
		await resume();
		// It could still be at work.
		expect(await linesOf(xolacer, chat)).toContain("Hello");
		vi.setSystemTime(Date.now() + 3 * HOUR);
		await resume();
		h.failsIn = "";
		// It failed again, and waits its turn behind the others.
		await resume();
		expect(await linesOf(xolacer, chat)).toContain("Hello");
		vi.setSystemTime(Date.now() + 3 * HOUR);
		await resume();
		expect(await linesOf(xolacer, chat)).toEqual([
			"accepted",
			"deleted",
			"ended",
		]);
		expect((await rowIn(chat))?.erasingSince).toBeUndefined();
	});

	it("takes all of a chat where the other's account goes while it fails half way", async () => {
		const chat = await openChat();
		await say(chat.seeker, chat, "Hello");
		h.failsIn = chat.conversationId;
		await deleteAccounts(chat.seeker);
		await deleteAccounts(chat.xolacer);
		expect(await rowIn(chat)).toBeNull();
		expect(
			await chat.root.run((ctx) => ctx.db.query("chat_items").collect())
		).toEqual([]);
	});

	it("takes all of a chat later where the second to go fails while the first is erased", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		await say(seeker, chat, "Hello");
		h.neverLeaves = xolacer.profileId;
		await deleteAccounts(seeker, xolacer);
		h.neverLeaves = "";
		vi.setSystemTime(Date.now() + 3 * HOUR);
		await root.mutation(internal.xolacers.accountDeletion.resume, {});
		await settle();
		expect(await rowIn(chat)).toBeNull();
		expect(
			await root.run((ctx) => ctx.db.query("chat_members").collect())
		).toEqual([]);
	});

	it("says still that a block ended a chat", async () => {
		const chat = await openChat();
		await chat.seeker.t.mutation(api.xolacers.lifecycle.block, {
			conversationId: chat.conversationId,
		});
		await deleteAccounts(chat.xolacer);
		expect((await rowIn(chat))?.closedReason).toBe("blocked");
	});

	it("lets nobody ask again, or wait for an answer, in a chat it has come to", async () => {
		const { seeker, xolacer } = await strangers();
		const chat = await openChat({ seeker, xolacer });
		vi.useFakeTimers({ now: Date.now() });
		await xolacer.t.mutation(api.xolacers.lifecycle.rest, {
			conversationId: chat.conversationId,
		});
		const ask = () =>
			seeker.t.action(api.xolacers.requests.requestNow, {
				xolacerProfileId: xolacer.profileId,
			});
		const waiting = async () =>
			(await seeker.t.query(api.xolacers.requests.requests, {})).outgoing;
		await ask();
		expect(await waiting()).toHaveLength(1);
		await chat.root.run((ctx) => drainChats(ctx, xolacer.profileId));
		expect(await waiting()).toEqual([]);
		// As after a no that left the chat resting.
		await chat.root.run((ctx) =>
			ctx.db.patch("xolacer_conversations", chat.requestId, {
				status: "resting",
			})
		);
		await expectCode(ask, "xolacer_left");
	});

	it("changes nothing when it is done again", async () => {
		const chat = await openChat();
		const { requestId: chatId, root, seeker } = chat;
		await say(seeker, chat, "Hello");
		await deleteAccounts(seeker);
		const all = () =>
			root.run(async (ctx) => [
				await ctx.db.query("chat_conversations").collect(),
				await ctx.db.query("chat_items").collect(),
				await ctx.db.query("chat_members").collect(),
				await ctx.db.query("chat_removed_text").collect(),
				await ctx.db.query("xolacer_conversations").collect(),
			]);
		const before = await all();
		vi.setSystemTime(Date.now() + HOUR);
		await root.mutation(internal.xolacers.accountDeletion.leave, {
			chatId,
			profileId: seeker.profileId,
		});
		await settle();
		expect(await all()).toEqual(before);
	});

	it("says nothing new in a chat that a block on Stream had ended", async () => {
		const chat = await openChat();
		await blockOnStream(chat);
		await deleteAccounts(chat.seeker);
		expect(await linesOf(chat.xolacer, chat)).toEqual(["accepted"]);
	});

	it("says nothing new there either behind more chats than one step takes", async () => {
		const first = await openChat();
		let last = first;
		for (let n = 0; n < 100; n += 1) {
			// Nobody has many open at once.
			await last.xolacer.t.mutation(api.xolacers.lifecycle.end, {
				conversationId: last.conversationId,
			});
			last = await anotherChat(first, n + 3);
		}
		await blockOnStream(last);
		await deleteAccounts(first.seeker);
		expect(await linesOf(last.xolacer, last)).toEqual(["accepted"]);
	}, 30_000);

	it("still says nothing new there when it had to start again", async () => {
		const chat = await openChat();
		const { root, seeker, xolacer } = chat;
		await blockOnStream(chat);
		h.neverLeaves = seeker.profileId;
		await deleteAccounts(seeker);
		h.neverLeaves = "";
		vi.setSystemTime(Date.now() + 3 * HOUR);
		await root.mutation(internal.xolacers.accountDeletion.resume, {});
		await settle();
		const row = await rowIn(chat);
		expect([row?.erasingSince, row?.wasOver]).toEqual([undefined, undefined]);
		expect(await linesOf(xolacer, chat)).toEqual(["accepted"]);
	});

	it("leaves a chat ended for someone who signs in again before it is done", async () => {
		const { seeker, xolacer } = await strangers();
		const chat = await openChat({ seeker, xolacer });
		await beginDeleting(xolacer);
		await chat.root.run((ctx) => drainChats(ctx, xolacer.profileId));
		await xolacer.t.mutation(api.users.getOrCreate, { authProvider: "google" });
		await settle();
		expect(await xolacer.t.query(api.chat.reads.inbox, {})).toEqual([]);
		expect((await threadOf(seeker, chat))?.status).toBe("closed");
		await expectCode(
			() =>
				seeker.t.action(api.xolacers.requests.requestNow, {
					xolacerProfileId: xolacer.profileId,
				}),
			"xolacer_left"
		);
		expect(
			await seeker.t.query(api.xolacers.roster.profile, {
				now: Date.now(),
				xolacerProfileId: xolacer.profileId,
			})
		).toMatchObject({ conversation: null });
	});
});

describe("with Chat v1 switched", () => {
	const old = async ({ t }: SeededUser, { requestId }: Chat) => ({
		list: (await t.query(api.xolacerChat.myConversations, {})).filter(
			({ kind }) => kind === "pair"
		),
		one: await t.query(api.xolacerChat.getConversation, {
			conversationId: requestId,
		}),
	});

	it.each<[Side, Side]>([
		["seeker", "xolacer"],
		["xolacer", "seeker"],
	])(
		"off after the %s's deletion, builds on Stream show the %s no such chat, and it is back once on",
		async (gone, stays) => {
			const chat = await openChat();
			await say(chat[stays], chat, "Mine");
			await deleteAccounts(chat[gone]);
			vi.stubEnv("CHAT_V1_LIVE", "false");
			expect(await old(chat[stays], chat)).toEqual({ list: [], one: null });
			await expect(
				chat[stays].t.mutation(api.xolacerChat.archiveConversation, {
					conversationId: chat.requestId,
				})
			).rejects.toThrow("Conversation not found");
			await expect(
				chat[stays].t.mutation(api.productFeedbackFlags.flagMessage, {
					context: {
						appVersion: "1",
						platform: "ios",
						route: "/chat/x",
						themeName: "quiet",
					},
					conversationId: chat.requestId,
					messageId: "m",
				})
			).rejects.toThrow("Conversation not found");
			// Nor does bringing old chats over touch it.
			const before = await rowIn(chat);
			await chat.root.run(async (ctx) => {
				if (before) {
					await carryOver(ctx, before);
				}
			});
			vi.stubEnv("CHAT_V1_LIVE", "true");
			expect(await linesOf(chat[stays], chat)).toEqual([
				"accepted",
				"Mine",
				"ended",
			]);
		}
	);

	/** A chat with more in it than one batch takes, which the seeker's deletion began to take whole. */
	async function goingWhole() {
		const chat = await openChat();
		const { conversationId, root, seeker } = chat;
		const itemId = await say(seeker, chat, "Hello");
		await root.run(async (ctx) => {
			for (let n = 0; n < 150; n += 1) {
				await ctx.db.insert("moderation_verdicts", {
					at: 0,
					categories: [],
					conversationId,
					decision: "none",
					itemId,
					scores: {},
					source: "moderation",
				});
			}
		});
		vi.stubEnv("CHAT_V1_LIVE", "false");
		await root.run((ctx) => drainChats(ctx, seeker.profileId));
		expect(await rowIn(chat)).not.toBeNull();
		return chat;
	}

	it("on half way, a chat that began to go whole goes whole", async () => {
		const chat = await goingWhole();
		const { seeker } = chat;
		vi.stubEnv("CHAT_V1_LIVE", "true");
		await deleteAccounts(seeker);
		expect(await rowIn(chat)).toBeNull();
		expect(await threadOf(chat.xolacer, chat)).toBeNull();
	});

	it("on after they signed in again, a chat that began to go whole still goes, and no other", async () => {
		const chat = await goingWhole();
		const { root, seeker, xolacer } = chat;
		// Back before the rest of it went: their deletion stops there.
		await root.run((ctx) =>
			ctx.db.patch("users", seeker.userId, { accountStatus: "purging" })
		);
		await seeker.t.mutation(api.users.getOrCreate, { authProvider: "google" });
		await root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: seeker.userId,
		});
		vi.stubEnv("CHAT_V1_LIVE", "true");
		const other = await anotherChat(chat, 3);
		const resume = async () => {
			await root.mutation(internal.xolacers.accountDeletion.resume, {});
			await settle();
		};
		await resume();
		expect(await rowIn(chat)).not.toBeNull();
		await root.run((ctx) =>
			ctx.db.patch("xolacer_conversations", chat.requestId, {
				streamChannelId: "on-stream",
			})
		);
		vi.setSystemTime(Date.now() + 2 * HOUR);
		await resume();
		expect(await rowIn(chat)).toBeNull();
		// An old build can still write there, and nothing would check it.
		expect(
			(await allScheduledCalls(root))
				.filter(({ name }) => name.endsWith("xolacerChat:freezeBlocked"))
				.map(({ args }) => args)
		).toContainEqual({ channelId: "on-stream", tries: 0 });
		expect(await threadOf(xolacer, chat)).toBeNull();
		expect(await rowIn(other)).toMatchObject({ status: "open" });
	});

	it("off half way, each chat ends the way it began", async () => {
		const chat = await openChat();
		await say(chat.seeker, chat, "Hello");
		await beginDeleting(chat.seeker);
		await chat.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: chat.seeker.userId,
		});
		vi.stubEnv("CHAT_V1_LIVE", "false");
		await settle();
		vi.stubEnv("CHAT_V1_LIVE", "true");
		expect(await linesOf(chat.xolacer, chat)).toEqual([
			"accepted",
			"deleted",
			"ended",
		]);
	});
});

it("a Xolacer who is gone can't be rated", async () => {
	const chat = await openChat();
	const { conversationId, seeker, xolacer } = chat;
	vi.setSystemTime(Date.now() + HOUR);
	for (let n = 0; n < 8; n += 1) {
		await say(seeker, chat, "Hi");
		await say(xolacer, chat, "Hi");
	}
	await chat.xolacer.t.mutation(api.xolacers.lifecycle.end, { conversationId });
	const mine = () =>
		seeker.t.query(api.xolacers.ratings.mine, { conversationId });
	expect(await mine()).not.toBeNull();
	await deleteAccounts(xolacer);
	expect(await mine()).toBeNull();
	await expectCode(
		() =>
			seeker.t.action(api.xolacers.ratings.rateNow, {
				conversationId,
				rating: 5,
			}),
		"not_rateable"
	);
});
