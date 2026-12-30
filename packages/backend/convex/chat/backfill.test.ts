// @vitest-environment edge-runtime
/** Xolacer chats that began on Stream, carried over to Chat v1 (`docs/plan/chat-v1.md` §9.1). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
	allScheduledCalls,
	becomeXolacer,
	blockOnStream,
	expectCode,
	requestedPair,
} from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { drainChats } from "../xolacers/accountDeletion";

const h = vi.hoisted(() => ({ capture: vi.fn() }));
// The deletion job loads some of these before this file's own imports are ready.
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../chat/moderation/check", async (original) =>
	(await mocks()).chatCheckMock(
		original<typeof import("../chat/moderation/check")>
	)
);
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../lib/rateLimits", async () => (await mocks()).rateLimiterMock());
vi.mock("../posthog", () => ({ posthog: { capture: h.capture } }));
vi.mock("../presence", () => ({ presentProfileIds: async () => new Set() }));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock());

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 10, 12);

type Row = Doc<"xolacer_conversations">;
type Pair = Awaited<ReturnType<typeof requestedPair>>;
type Chat = Pick<Pair, "requestId" | "root">;
type Root = Pair["root"];
const SIDES = ["seeker", "xolacer"] as const;

const live = (on: boolean) => vi.stubEnv("CHAT_V1_LIVE", String(on));

beforeEach(() => {
	h.capture.mockReset().mockResolvedValue(undefined);
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
	live(false);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const rowOf = async ({ requestId, root }: Pick<Pair, "requestId" | "root">) => {
	const row = await root.run((ctx) =>
		ctx.db.get("xolacer_conversations", requestId)
	);
	if (!row) {
		throw new Error("The chat's row is gone");
	}
	return row;
};
const change = ({ requestId, root }: Chat, row: Partial<Row>) =>
	root.run((ctx) => ctx.db.patch("xolacer_conversations", requestId, row));

/** The end of an old build's accept, once Stream has the channel. */
const oldAccept = ({ requestId, root }: Pair) =>
	root.mutation(internal.xolacerChat.markAccepted, {
		conversationId: requestId,
		streamChannelId: "xolacer_1",
	});

const coresIn = ({ root }: Chat) =>
	root.run((ctx) => ctx.db.query("chat_conversations").collect());

const declareAdult = ({ t }: SeededUser) =>
	t.mutation(api.age.declarations.declare, {
		dateOfBirth: "1990-05-01",
		platform: "ios",
		promptVersion: "xolacer_chat.v1",
		surface: "xolacer_chat",
	});

const inboxOf = ({ t }: SeededUser) => t.query(api.chat.reads.inbox, {});

describe("an old build's accept", () => {
	it("makes the core with the row, which nobody sees until Chat v1 is on", async () => {
		const pair = await requestedPair();
		expect(await oldAccept(pair)).toBeNull();

		const { conversationId, ...row } = await rowOf(pair);
		expect(row).toMatchObject({
			acceptedAt: NOW,
			lastMessageAt: NOW,
			status: "open",
			streamChannelId: "xolacer_1",
		});
		expect(await coresIn(pair)).toMatchObject([
			{ _id: conversationId, status: "open" },
		]);
		await expectCode(() => inboxOf(pair.seeker), "not_live");

		live(true);
		for (const side of SIDES) {
			expect(await inboxOf(pair[side])).toMatchObject([
				{ conversationId, status: "open", unread: 0 },
			]);
		}
	});
});

/** One batch of the migration, from where the last one stopped. */
const batch = (root: Root, cursor: string | null, batchSize: number) =>
	root.mutation(internal.migrations.carryOverChats, {
		batchSize,
		cursor,
		dryRun: false,
		oneBatchOnly: true,
	});
const migrate = (root: Root) => batch(root, null, 100);
const check = (root: Root) => root.action(internal.chat.backfill.check, {});

/** A chat from before the core, as the accept left its row then. */
async function streamChat(row: Partial<Row> = {}) {
	const pair = await requestedPair();
	await change(pair, {
		acceptedAt: NOW - 30 * DAY,
		lastMessageAt: NOW - 3 * DAY,
		requestExpiresAt: undefined,
		requestedAt: NOW - 31 * DAY,
		status: "open",
		streamChannelId: "xolacer_1",
		...row,
	});
	return pair;
}

const rowIn = async (who: SeededUser) => {
	const { page } = await who.t.query(api.chat.reads.archived, {
		paginationOpts: { cursor: null, numItems: 10 },
	});
	return {
		archived: page.map(({ status }) => status),
		list: (await inboxOf(who)).map(({ status }) => status),
	};
};

/** Everything the two paths keep about chats. */
const tables = (root: Root) =>
	root.run(async (ctx) => ({
		blocks: await ctx.db.query("chat_blocks").collect(),
		conversations: await ctx.db.query("chat_conversations").collect(),
		items: await ctx.db.query("chat_items").collect(),
		members: await ctx.db.query("chat_members").collect(),
		rows: await ctx.db.query("xolacer_conversations").collect(),
		states: await ctx.db.query("chat_states").collect(),
	}));

/** Lapsed, and then taken off their own list for good. */
const deletedBy = (who: "seeker" | "xolacer") =>
	({
		closedReason: "expired",
		status: "closed",
		...(who === "seeker"
			? { deletedByUser: true }
			: { deletedByXolacer: true }),
	}) as const;

const askedAgain = { requestedAt: NOW - HOUR, status: "requested" } as const;

describe("carrying a chat over", () => {
	it.each<[string, Partial<Row>, string]>([
		["open", {}, "open"],
		["resting", { restingReason: "quiet", status: "resting" }, "resting"],
		[
			"resting, from before a reason was kept",
			{ status: "resting" },
			"resting",
		],
		[
			"asked for again as it rested",
			{ ...askedAgain, restingReason: "manual" },
			"resting",
		],
		["asked for again once it was over", askedAgain, "closed"],
		[
			"declined since",
			{ closedReason: "declined", declinedAt: NOW, status: "closed" },
			"closed",
		],
		[
			"open, with nothing else on its row",
			{
				acceptedAt: undefined,
				lastMessageAt: undefined,
				streamChannelId: undefined,
			},
			"open",
		],
		[
			"over, with only when it was accepted on its row",
			{
				closedReason: "xolacer_left",
				status: "closed",
				streamChannelId: undefined,
			},
			"closed",
		],
	])("that is %s, leaves both with it as it stood", async (_, row, status) => {
		const pair = await streamChat(row);
		const { conversationId: _none, ...before } = await rowOf(pair);
		await migrate(pair.root);
		const { conversationId, ...after } = await rowOf(pair);
		expect(after).toEqual(before);
		expect(conversationId).toBeDefined();
		live(true);
		for (const side of SIDES) {
			expect(await inboxOf(pair[side])).toMatchObject([
				{
					conversationId,
					lastItem: null,
					markedUnread: false,
					status,
					unread: 0,
				},
			]);
		}
	});

	it("tells nobody: no push, no analytics, nothing unread and nothing in the timeline", async () => {
		const pair = await streamChat();
		const calls = await allScheduledCalls(pair.root);
		h.capture.mockClear();
		await migrate(pair.root);
		expect(await allScheduledCalls(pair.root)).toEqual(calls);
		expect(h.capture).not.toHaveBeenCalled();
		expect((await tables(pair.root)).items).toEqual([]);
		live(true);
		for (const side of SIDES) {
			expect(await pair[side].t.query(api.chat.reads.badge, {})).toEqual({
				unread: 0,
			});
		}
	});

	it("keeps when they last talked: the list's order, and what the quiet sweep goes by", async () => {
		const busy = await streamChat({ lastMessageAt: NOW - HOUR });
		const { root, seeker } = busy;
		const other = await asNewUser(3, root);
		await becomeXolacer(other);
		await root.run((ctx) =>
			ctx.db.insert("xolacer_conversations", {
				acceptedAt: NOW - 40 * DAY,
				lastMessageAt: NOW - 13 * DAY,
				requestedAt: NOW - 40 * DAY,
				status: "open",
				streamChannelId: "xolacer_2",
				userProfileId: seeker.profileId,
				xolacerProfileId: other.profileId,
			})
		);
		vi.setSystemTime(NOW + HOUR);
		await migrate(root);
		live(true);
		await root.mutation(internal.xolacers.quiet.sweep, {});
		expect(await inboxOf(seeker)).toMatchObject([
			{ lastItemAt: NOW - HOUR, status: "open" },
			{ lastItemAt: NOW - 13 * DAY, status: "open" },
		]);
		vi.setSystemTime(NOW + 2 * DAY);
		await root.mutation(internal.xolacers.quiet.sweep, {});
		// The quiet one rests, which is news: it comes first.
		expect(await inboxOf(seeker)).toMatchObject([
			{ lastItemAt: NOW + 2 * DAY, status: "resting" },
			{ lastItemAt: NOW - HOUR, status: "open" },
		]);
	});

	it("keeps it archived for whoever had it so, unless something has happened since", async () => {
		const pair = await streamChat({
			archivedByUserAt: NOW - DAY,
			archivedByXolacerAt: NOW - 4 * DAY,
		});
		await migrate(pair.root);
		live(true);
		expect(await rowIn(pair.seeker)).toEqual({ archived: ["open"], list: [] });
		expect(await rowIn(pair.xolacer)).toEqual({ archived: [], list: ["open"] });
	});

	it("leaves out who deleted it from their list", async () => {
		const pair = await streamChat({
			archivedByXolacerAt: NOW,
			closedReason: "expired",
			deletedByXolacer: true,
			status: "closed",
		});
		await migrate(pair.root);
		live(true);
		expect(await rowIn(pair.xolacer)).toEqual({ archived: [], list: [] });
		expect(await rowIn(pair.seeker)).toEqual({
			archived: [],
			list: ["closed"],
		});
	});

	it.each([
		["the first run", 1],
		["the second", 2],
	])(
		"leaves no gap in the archive where one they deleted was, after %s",
		async (_, runs) => {
			const kept = await streamChat({ archivedByXolacerAt: NOW - HOUR });
			const { root, xolacer } = kept;
			const seeker = await asNewUser(9, root);
			const { _creationTime, _id, ...row } = await rowOf(kept);
			await root.run((ctx) =>
				ctx.db.insert("xolacer_conversations", {
					...row,
					...deletedBy("xolacer"),
					archivedByXolacerAt: NOW,
					userProfileId: seeker.profileId,
				})
			);
			for (let run = 0; run < runs; run += 1) {
				await migrate(root);
			}
			live(true);
			const { page } = await xolacer.t.query(api.chat.reads.archived, {
				paginationOpts: { cursor: null, numItems: 1 },
			});
			expect(page).toMatchObject([{ status: "open" }]);
		}
	);

	it("shows people as each other knows them", async () => {
		const pair = await streamChat({ camperTag: "AB12" });
		await migrate(pair.root);
		live(true);
		expect((await inboxOf(pair.seeker))[0]?.counterpart?.nameShown).toBe(
			"River"
		);
		expect((await inboxOf(pair.xolacer))[0]?.counterpart?.nameShown).toBe(
			"Camper AB12"
		);
	});

	it.each<[string, Partial<Row>]>([
		["waits for its first answer", { status: "requested" }],
		["was declined", { closedReason: "declined", status: "closed" }],
		["lapsed", { closedReason: "expired", status: "closed" }],
		["was blocked unanswered", { closedReason: "blocked", status: "closed" }],
	])("makes none of a request that %s", async (_, row) => {
		const pair = await requestedPair();
		await change(pair, row);
		const before = await tables(pair.root);
		await migrate(pair.root);
		expect(await tables(pair.root)).toEqual(before);
		expect(await check(pair.root)).toMatchObject({
			leftToDo: 0,
			skippedNeverAccepted: 1,
		});
	});

	it.each(SIDES)(
		"makes none where the %s has no account left",
		async (side) => {
			const pair = await streamChat();
			await pair.root.run((ctx) =>
				ctx.db.delete("emotional_profiles", pair[side].profileId)
			);
			const before = await tables(pair.root);
			await migrate(pair.root);
			expect(await tables(pair.root)).toEqual(before);
			expect(await check(pair.root)).toMatchObject({
				leftToDo: 0,
				skippedPersonGone: 1,
			});
		}
	);

	it("makes none where the deletion of an account came to the chat", async () => {
		const pair = await streamChat({ xolacerDeletedAt: NOW });
		await migrate(pair.root);
		expect(await check(pair.root)).toMatchObject({
			leftToDo: 0,
			skippedPersonGone: 1,
		});
		expect((await tables(pair.root)).conversations).toEqual([]);
	});

	it("goes on for a Xolacer who paused, was made a plain user, or whose profile is gone", async () => {
		const pair = await streamChat();
		await pair.root.run(async (ctx) => {
			await ctx.db.patch("users", pair.xolacer.userId, { isXolacer: false });
			for (const profile of await ctx.db.query("xolacer_profiles").collect()) {
				await ctx.db.delete("xolacer_profiles", profile._id);
			}
		});
		await migrate(pair.root);
		live(true);
		expect(await inboxOf(pair.seeker)).toMatchObject([
			{ counterpart: { nameShown: "Xolacer" }, status: "open" },
		]);
	});
});

/** What an old build calls, and what a new one does. */
const old = api.xolacerChat;
const { accept } = api.xolacers.requests;
const { block, end, pickBackUp, rest } = api.xolacers.lifecycle;

const coreId = async (chat: Chat) => {
	const { conversationId } = await rowOf(chat);
	if (!conversationId) {
		throw new Error("The chat has no conversation");
	}
	return conversationId;
};
/** Row and core, which never say different things. */
const standing = async (chat: Chat) => {
	const { conversationId, status } = await rowOf(chat);
	const core = (await coresIn(chat)).find(({ _id }) => _id === conversationId);
	return [status, core?.status];
};
const eventsIn = async ({ root }: Chat) =>
	(await tables(root)).items.flatMap(({ event }) => event?.kind ?? []);

/** The two ways a chat comes to have both ids. */
const BOTH_IDS: [string, () => Promise<Pair>][] = [
	[
		"accepted by an old build",
		async () => {
			const pair = await requestedPair();
			await oldAccept(pair);
			return pair;
		},
	],
	[
		"carried over",
		async () => {
			const pair = await streamChat();
			await migrate(pair.root);
			return pair;
		},
	],
];

describe.each(BOTH_IDS)("a chat on Stream and here, %s", (_, make) => {
	const adults = async (pair: Pair) => {
		for (const side of SIDES) {
			await pair[side].t.mutation(api.age.declarations.declare, {
				dateOfBirth: "1990-05-01",
				platform: "ios",
				promptVersion: "xolacer_chat.v1",
				surface: "xolacer_chat",
			});
		}
	};
	const row = ({ requestId }: Chat) => ({ conversationId: requestId });

	it.each([true, false])(
		"rests in both by an old build, Chat v1 on: %s, and wakes with it off",
		async (on) => {
			const chat = await make();
			await adults(chat);
			live(on);
			await chat.xolacer.t.mutation(old.restConversation, row(chat));
			expect(await standing(chat)).toEqual(["resting", "resting"]);
			vi.setSystemTime(NOW + HOUR);
			live(false);
			expect(
				await chat.seeker.t.mutation(old.resumeConversation, {
					...row(chat),
					clientVersion: "1.20.0",
				})
			).toEqual({ resumed: true });
			expect(await standing(chat)).toEqual(["open", "open"]);
			expect((await rowOf(chat)).streamChannelId).toBe("xolacer_1");
		}
	);

	it("rests, wakes and ends in both from the new chat", async () => {
		const chat = await make();
		await adults(chat);
		live(true);
		const args = { conversationId: await coreId(chat) };
		await chat.xolacer.t.mutation(rest, args);
		expect(await standing(chat)).toEqual(["resting", "resting"]);
		await chat.seeker.t.mutation(pickBackUp, args);
		expect(await standing(chat)).toEqual(["open", "open"]);
		await chat.xolacer.t.mutation(end, args);
		expect(await standing(chat)).toEqual(["closed", "closed"]);
	});

	it("rests by the one sweep that is on", async () => {
		const chat = await make();
		vi.setSystemTime(NOW + 20 * DAY);
		await chat.root.mutation(internal.xolacers.quiet.sweep, {});
		expect(await standing(chat)).toEqual(["open", "open"]);
		live(true);
		await chat.root.mutation(internal.xolacerChat.sweep, {});
		expect(await standing(chat)).toEqual(["open", "open"]);
		await chat.root.mutation(internal.xolacers.quiet.sweep, {});
		expect(await standing(chat)).toEqual(["resting", "resting"]);
	});

	it("rests by the old sweep while Chat v1 is off", async () => {
		const chat = await make();
		vi.setSystemTime(NOW + 20 * DAY);
		await chat.root.mutation(internal.xolacerChat.sweep, {});
		expect(await standing(chat)).toEqual(["resting", "resting"]);
	});

	it.each([
		["an old build", false],
		["the new chat", true],
	] as const)(
		"wakes, and is never made twice, when a second ask is accepted by %s",
		async (by, on) => {
			const chat = await make();
			await adults(chat);
			const id = await coreId(chat);
			await chat.xolacer.t.mutation(old.restConversation, row(chat));
			await change(chat, askedAgain);
			live(on);
			if (by === "the new chat") {
				await chat.xolacer.t.mutation(accept, { requestId: chat.requestId });
			} else {
				await oldAccept(chat);
			}
			expect(await coreId(chat)).toBe(id);
			expect(await coresIn(chat)).toHaveLength(1);
			expect(await standing(chat)).toEqual(["open", "open"]);
			expect((await eventsIn(chat)).at(-1)).toBe("asked_again");
		}
	);

	it.each([true, false])(
		"ends in both, and freezes on Stream, by a block, Chat v1 on: %s",
		async (on) => {
			const chat = await make();
			live(on);
			if (on) {
				await chat.seeker.t.mutation(block, {
					conversationId: await coreId(chat),
				});
			} else {
				await chat.seeker.t.mutation(
					internal.xolacerChat.markBlocked,
					row(chat)
				);
			}
			expect(await standing(chat)).toEqual(["closed", "closed"]);
			const freezes = (await allScheduledCalls(chat.root)).filter(({ name }) =>
				name.endsWith("xolacerChat:freezeBlocked")
			);
			expect(freezes.map(({ args }) => args.channelId)).toEqual(["xolacer_1"]);
			live(true);
			expect(await rowIn(chat.xolacer)).toEqual({ archived: [], list: [] });
			expect(await rowIn(chat.seeker)).toEqual({
				archived: [],
				// Blocked before the switch, it is hidden from both.
				list: on ? ["closed"] : [],
			});
		}
	);
});

describe("a request waiting on the old path as Chat v1 goes on", () => {
	it.each([
		["for the first time", {}],
		[
			"again, carried over",
			{
				...askedAgain,
				acceptedAt: NOW - 30 * DAY,
				streamChannelId: "xolacer_1",
			},
		],
	])("is shown and can be accepted: asked %s", async (_, row) => {
		const pair = await requestedPair();
		await change(pair, {
			requestExpiresAt: undefined,
			requestedAt: NOW - HOUR,
			...row,
		});
		await migrate(pair.root);
		live(true);
		const { incoming } = await pair.xolacer.t.query(
			api.xolacers.requests.requests,
			{}
		);
		expect(incoming).toMatchObject([{ requestId: pair.requestId }]);
		await pair.xolacer.t.mutation(accept, { requestId: pair.requestId });
		expect(await standing(pair)).toEqual(["open", "open"]);
	});
});

describe("a chat blocked before the switch", () => {
	const blockedBy = (
		by: (typeof SIDES)[number],
		pair: Awaited<ReturnType<typeof requestedPair>>
	) =>
		pair[by].t.mutation(internal.xolacerChat.markBlocked, {
			conversationId: pair.requestId,
		});

	describe.each(SIDES)("by the %s", (by) => {
		it.each<[string, () => ReturnType<typeof requestedPair>]>([
			[
				"on Stream alone",
				async () => {
					const pair = await streamChat();
					await blockedBy(by, pair);
					return pair;
				},
			],
			[
				"once it was carried over",
				async () => {
					const pair = await streamChat({ archivedByUserAt: NOW });
					await migrate(pair.root);
					await blockedBy(by, pair);
					return pair;
				},
			],
			[
				"where an old build's accept made it",
				async () => {
					const pair = await requestedPair();
					await pair.root.mutation(internal.xolacerChat.markAccepted, {
						conversationId: pair.requestId,
						streamChannelId: "xolacer_1",
					});
					await blockedBy(by, pair);
					return pair;
				},
			],
		])("is hidden from both, %s, and holds both ways", async (_, blocked) => {
			const pair = await blocked();
			await migrate(pair.root);
			await migrate(pair.root);
			const { conversationId } = await rowOf(pair);
			if (!conversationId) {
				throw new Error("No conversation");
			}
			live(true);
			for (const side of SIDES) {
				const { t } = pair[side];
				expect(await rowIn(pair[side])).toEqual({ archived: [], list: [] });
				expect(await t.query(api.chat.settings.intro, {})).toMatchObject({
					hadOldChats: false,
				});
				await expectCode(
					() =>
						t.mutation(api.chat.messages.send, {
							clientId: "hi",
							conversationId,
							text: "Hi",
						}),
					"chat_not_found"
				);
			}
			await declareAdult(pair.seeker);
			await expectCode(
				() =>
					pair.seeker.t.action(api.xolacers.requests.requestNow, {
						xolacerProfileId: pair.xolacer.profileId,
					}),
				"not_taking"
			);
		});
	});

	it("takes the pair's other chat, the other way round, from both too", async () => {
		const pair = await streamChat();
		await pair.root.run((ctx) =>
			ctx.db.insert("xolacer_conversations", {
				acceptedAt: NOW - HOUR,
				requestedAt: NOW - HOUR,
				status: "open",
				streamChannelId: "xolacer_back",
				userProfileId: pair.xolacer.profileId,
				xolacerProfileId: pair.seeker.profileId,
			})
		);
		await migrate(pair.root);
		await blockedBy("seeker", pair);
		live(true);
		for (const side of SIDES) {
			expect(await rowIn(pair[side])).toEqual({ archived: [], list: [] });
		}
	});

	it("lets neither write, in either of their chats, where nobody recorded who made it", async () => {
		const pair = await streamChat();
		await blockOnStream(pair);
		await migrate(pair.root);
		const { blocks, conversations } = await tables(pair.root);
		expect(blocks).toEqual([]);
		// The other one stands as its row did, and takes its place until it goes quiet.
		expect(conversations.map(({ status }) => status)).toEqual([
			"open",
			"closed",
		]);
		live(true);
		for (const side of SIDES) {
			for (const { _id, status } of conversations) {
				await expectCode(
					() =>
						pair[side].t.mutation(api.chat.messages.send, {
							clientId: _id,
							conversationId: _id,
							text: "Hi",
						}),
					// The one that was blocked isn't theirs to open, and the other reads as ended.
					status === "closed" ? "chat_not_found" : "ended"
				);
			}
		}
	});

	it("keeps one nobody recorded a blocker for hidden from both, as the old list did", async () => {
		const pair = await streamChat({
			archivedByUserAt: NOW,
			closedReason: "blocked",
			status: "closed",
		});
		await migrate(pair.root);
		await migrate(pair.root);
		const { conversationId } = await rowOf(pair);
		if (!conversationId) {
			throw new Error("No conversation");
		}
		const { states } = await tables(pair.root);
		expect(states.map(({ archivedAt }) => archivedAt)).toEqual([
			undefined,
			undefined,
		]);
		live(true);
		for (const side of SIDES) {
			const { t } = pair[side];
			expect(await rowIn(pair[side])).toEqual({ archived: [], list: [] });
			expect(await t.query(api.chat.reads.archivedCount, {})).toMatchObject({
				count: 0,
			});
			expect(await t.query(api.chat.reads.badge, {})).toMatchObject({
				unread: 0,
			});
			expect(
				await t.query(api.chat.reads.thread, { conversationId })
			).toBeNull();
		}
	});
});

it("goes with either person's account while Chat v1 is off", async () => {
	const pair = await streamChat();
	await migrate(pair.root);
	while (await pair.root.run((ctx) => drainChats(ctx, pair.seeker.profileId))) {
		// Until there is no more to delete.
	}
	expect(await tables(pair.root)).toEqual({
		blocks: [],
		conversations: [],
		items: [],
		members: [],
		rows: [],
		states: [],
	});
});

/** A row of each kind, all in one world. */
async function mixed() {
	const first = await streamChat();
	const { root, seeker } = first;
	const rows: Partial<Row>[] = [
		{ restingReason: "manual", status: "resting" },
		{ closedReason: "blocked", status: "closed" },
		{ ...askedAgain, restingReason: "quiet" },
		{ archivedByUserAt: NOW },
		{ closedReason: "expired", deletedByUser: true, status: "closed" },
		{ acceptedAt: undefined, status: "requested", streamChannelId: undefined },
		{
			acceptedAt: undefined,
			closedReason: "declined",
			status: "closed",
			streamChannelId: undefined,
		},
	];
	const chats: (Chat & { xolacer: SeededUser })[] = [first];
	for (const [n, row] of rows.entries()) {
		const xolacer = await asNewUser(10 + n, root);
		await becomeXolacer(xolacer);
		const requestId = await root.run((ctx) =>
			ctx.db.insert("xolacer_conversations", {
				acceptedAt: NOW - 20 * DAY,
				lastMessageAt: NOW - 2 * DAY,
				requestedAt: NOW - 20 * DAY,
				status: "open",
				streamChannelId: `xolacer_${n}`,
				userProfileId: seeker.profileId,
				xolacerProfileId: xolacer.profileId,
				...row,
			})
		);
		chats.push({ requestId, root, xolacer });
	}
	return { chats, root, seeker };
}

describe("running it", () => {
	it("a second time changes nothing, with the switch off and after it went on", async () => {
		const { root } = await mixed();
		expect(await check(root)).toEqual({
			behind: 0,
			carriedOver: 0,
			chatLive: false,
			leftToDo: 6,
			skippedNeverAccepted: 2,
			skippedPersonGone: 0,
		});
		await migrate(root);
		const once = await tables(root);
		expect(once.conversations).toHaveLength(6);
		vi.setSystemTime(NOW + DAY);
		await migrate(root);
		expect(await tables(root)).toEqual(once);
		live(true);
		await root.mutation(internal.chat.cutover.record, {});
		await migrate(root);
		expect(await tables(root)).toEqual(once);
		expect(await check(root)).toEqual({
			behind: 0,
			carriedOver: 6,
			chatLive: true,
			leftToDo: 0,
			skippedNeverAccepted: 2,
			skippedPersonGone: 0,
		});
	});

	it("stopped halfway, goes on, with old builds at work in between", async () => {
		const { chats, root, seeker } = await mixed();
		const { continueCursor } = await batch(root, null, 4);
		expect(await check(root)).toMatchObject({ carriedOver: 4, leftToDo: 2 });

		const [open, , , , archived, , waiting] = chats;
		// The first has its core already, the second not yet, and the third asks for the first time.
		await open.xolacer.t.mutation(api.xolacerChat.restConversation, {
			conversationId: open.requestId,
		});
		await seeker.t.mutation(api.xolacerChat.unarchiveConversation, {
			conversationId: archived.requestId,
		});
		await archived.xolacer.t.mutation(api.xolacerChat.restConversation, {
			conversationId: archived.requestId,
		});
		await root.mutation(internal.xolacerChat.markAccepted, {
			conversationId: waiting.requestId,
			streamChannelId: "xolacer_new",
		});

		await batch(root, continueCursor, 100);
		const { conversations, rows } = await tables(root);
		const core = new Map(conversations.map((c) => [c._id, c.status]));
		expect(conversations).toHaveLength(7);
		for (const row of rows) {
			if (row.conversationId && row.status !== "requested") {
				expect(core.get(row.conversationId)).toBe(row.status);
			}
		}
		expect(await check(root)).toMatchObject({ carriedOver: 7, leftToDo: 0 });
	});

	it.each<[string, (pair: Pair) => Promise<unknown>]>([
		["they talked", (pair) => change(pair, { lastMessageAt: NOW + HOUR })],
		[
			"one archived it",
			({ requestId, seeker }) =>
				seeker.t.mutation(old.archiveConversation, {
					conversationId: requestId,
				}),
		],
		[
			"one who had deleted it was asked again",
			(pair) => change(pair, { deletedByXolacer: undefined }),
		],
		[
			"the Xolacer's name changed",
			({ root }) =>
				root.run(async (ctx) => {
					const profile = await ctx.db.query("xolacer_profiles").first();
					if (profile) {
						await ctx.db.patch("xolacer_profiles", profile._id, {
							displayName: "Brook",
						});
					}
				}),
		],
	])("is told to go again once %s after the last run", async (_, since) => {
		const pair = await streamChat(deletedBy("xolacer"));
		const { root } = pair;
		await migrate(root);
		expect(await check(root)).toMatchObject({ behind: 0, leftToDo: 0 });
		vi.setSystemTime(NOW + HOUR);
		await since(pair);
		expect(await check(root)).toMatchObject({ behind: 1, leftToDo: 0 });
		await migrate(root);
		expect(await check(root)).toMatchObject({ behind: 0, leftToDo: 0 });
	});

	it("isn't told to go again for a chat it would pass over, with nobody left on one side", async () => {
		const pair = await streamChat();
		await migrate(pair.root);
		await change(pair, { lastMessageAt: NOW + HOUR });
		await pair.root.run((ctx) =>
			ctx.db.delete("emotional_profiles", pair.seeker.profileId)
		);
		expect(await check(pair.root)).toMatchObject({ behind: 0, carriedOver: 1 });
	});

	it("again just before the switch, brings over talk on Stream and who archived it since", async () => {
		const pair = await streamChat({ archivedByXolacerAt: NOW });
		await migrate(pair.root);
		vi.setSystemTime(NOW + DAY);
		await change(pair, { lastMessageAt: NOW + DAY });
		vi.setSystemTime(NOW + 2 * DAY);
		await pair.seeker.t.mutation(api.xolacerChat.archiveConversation, {
			conversationId: pair.requestId,
		});
		await migrate(pair.root);
		live(true);
		expect(await rowIn(pair.seeker)).toEqual({ archived: ["open"], list: [] });
		expect(await inboxOf(pair.xolacer)).toMatchObject([
			{ lastItemAt: NOW + DAY },
		]);
	});

	it.each(SIDES)(
		"again, takes away one the %s has deleted since",
		async (side) => {
			const pair = await streamChat({
				closedReason: "expired",
				status: "closed",
			});
			await migrate(pair.root);
			await pair[side].t.mutation(api.xolacerChat.deleteConversation, {
				conversationId: pair.requestId,
			});
			await migrate(pair.root);
			live(true);
			const other = side === "seeker" ? pair.xolacer : pair.seeker;
			expect(await rowIn(pair[side])).toEqual({ archived: [], list: [] });
			expect(await rowIn(other)).toEqual({ archived: [], list: ["closed"] });
		}
	);

	it.each(SIDES)(
		"again, gives one the %s deleted back to them once it was asked for since",
		async (side) => {
			const pair = await streamChat({
				closedReason: "expired",
				status: "closed",
			});
			const { root, seeker, xolacer } = pair;
			await migrate(root);
			await pair[side].t.mutation(old.deleteConversation, {
				conversationId: pair.requestId,
			});
			await declareAdult(seeker);
			await seeker.t.mutation(old.requestConversation, {
				xolacerProfileId: xolacer.profileId,
			});
			await xolacer.t.mutation(old.declineRequest, {
				conversationId: pair.requestId,
			});
			await migrate(root);
			live(true);
			for (const { t } of [seeker, xolacer]) {
				const inbox = await t.query(api.chat.reads.inbox, {});
				expect(inbox).toMatchObject([{ status: "closed" }]);
			}
		}
	);

	it.each([false, true])(
		"again, puts a chat from before the list was ordered back in it, with the switch on: %s",
		async (on) => {
			const pair = await streamChat();
			await migrate(pair.root);
			await pair.root.run(async (ctx) => {
				for (const { _id } of await ctx.db.query("chat_states").collect()) {
					await ctx.db.patch("chat_states", _id, { lastItemAt: undefined });
				}
			});
			live(on);
			if (on) {
				await pair.root.mutation(internal.chat.cutover.record, {});
			}
			expect(await check(pair.root)).toMatchObject({ behind: 1 });
			await migrate(pair.root);
			expect(await check(pair.root)).toMatchObject({ behind: 0 });
			live(true);
			for (const who of [pair.seeker, pair.xolacer]) {
				expect(await inboxOf(who)).toMatchObject([
					{ lastItemAt: NOW - 3 * DAY },
				]);
			}
		}
	);

	it("again, shows the Xolacer by the name they go by now", async () => {
		const pair = await streamChat();
		await migrate(pair.root);
		await pair.root.run(async (ctx) => {
			const profile = await ctx.db.query("xolacer_profiles").first();
			if (profile) {
				await ctx.db.patch("xolacer_profiles", profile._id, {
					displayName: "Brook",
				});
			}
		});
		await migrate(pair.root);
		live(true);
		expect(await inboxOf(pair.seeker)).toMatchObject([
			{ counterpart: { nameShown: "Brook" } },
		]);
	});

	it.each([
		["after the switch", ["recorded"]],
		["after the switch, before its time is written", []],
		["after the switch was turned back", ["recorded", "off"]],
	])("%s, leaves what they did in the new chat", async (_, since) => {
		const pair = await streamChat({ archivedByUserAt: NOW });
		await migrate(pair.root);
		live(true);
		if (since.includes("recorded")) {
			await pair.root.mutation(internal.chat.cutover.record, {});
		}
		const { conversationId } = await rowOf(pair);
		if (!conversationId) {
			throw new Error("No conversation");
		}
		await pair.seeker.t.mutation(api.chat.states.unarchive, {
			conversationId,
		});
		await pair.xolacer.t.mutation(api.chat.states.archive, {
			conversationId,
		});
		vi.setSystemTime(NOW + DAY);
		await pair.xolacer.t.mutation(api.xolacers.lifecycle.rest, {
			conversationId,
		});
		live(!since.includes("off"));
		const before = await tables(pair.root);
		await migrate(pair.root);
		expect(await tables(pair.root)).toEqual(before);
	});
});
