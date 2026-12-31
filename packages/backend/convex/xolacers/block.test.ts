// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	allScheduledCalls,
	becomeXolacer,
	expectCode,
	openChat,
} from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	chatCheckMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";

const h = vi.hoisted(() => ({ capture: vi.fn() }));
vi.mock("../chat/moderation/check", (original) =>
	chatCheckMock(original<typeof import("../chat/moderation/check")>)
);
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
vi.mock("../presence", () => ({ presentProfileIds: async () => new Set() }));
vi.mock("../posthog", () => ({ posthog: { capture: h.capture } }));
vi.mock("../revenuecat", () => revenuecatMock());

/** A block between the two people of a Xolacer chat (`docs/plan/chat-v1.md` §5.1). */

const NOW = Date.UTC(2026, 11, 10, 12);
const { block, end, pickBackUp, rest } = api.xolacers.lifecycle;
const { accept, decline, requestNow, requests } = api.xolacers.requests;
const old = api.xolacerChat;

type Chat = Awaited<ReturnType<typeof openChat>>;
type Row = Doc<"xolacer_conversations">;
const SIDES = ["seeker", "xolacer"] as const;
const SAYS_BLOCKED = /block/i;

/** Stream, as an old build's block uses it: the channels it was asked to freeze. */
const stream: { calls: string[]; status: number } = { calls: [], status: 200 };

beforeEach(() => {
	h.capture.mockReset().mockResolvedValue(undefined);
	stream.calls = [];
	stream.status = 200;
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
	vi.stubEnv("STREAM_API_KEY", "key");
	vi.stubEnv("STREAM_API_SECRET", "secret");
	vi.stubGlobal("fetch", (url: string, { body }: RequestInit) => {
		// Signing up calls Stream too.
		if (body === '{"set":{"frozen":true}}') {
			stream.calls.push(new URL(url).pathname.split("/").at(-1) ?? "");
		}
		return Promise.resolve(new Response("{}", { status: stream.status }));
	});
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

const declare = (who: SeededUser) =>
	who.t.mutation(api.age.declarations.declare, {
		dateOfBirth: "1990-05-01",
		platform: "ios",
		promptVersion: "xolacer_chat.v1",
		surface: "xolacer_chat",
	});
async function opened() {
	const chat = await openChat();
	await declare(chat.seeker);
	return chat;
}
const act = (
	{ t }: SeededUser,
	what: typeof block | typeof end,
	{ conversationId }: Pick<Chat, "conversationId">
) => t.mutation(what, { conversationId });
const ask = ({ seeker, xolacer }: Pick<Chat, "seeker" | "xolacer">) =>
	seeker.t.action(requestNow, { xolacerProfileId: xolacer.profileId });
const say = (
	{ t }: SeededUser,
	{ conversationId }: Pick<Chat, "conversationId">,
	text = "Hi"
) =>
	t.mutation(api.chat.messages.send, { clientId: text, conversationId, text });

/** Two Xolacers who are each the other's seeker: two chats, one a direction. */
async function bothWays() {
	const there = await opened();
	await becomeXolacer(there.seeker);
	const back = await openChat({ seeker: there.xolacer, xolacer: there.seeker });
	return { back, there };
}

const oldBlock = ({ t }: SeededUser, conversationId: Row["_id"]) =>
	t.action(old.blockConversation, { conversationId });

/** Both ways someone can be blocked: from the new chat, and by a build still on Stream. */
const WAYS = [
	["the new chat", (who: SeededUser, chat: Chat) => act(who, block, chat)],
	[
		"an old build",
		(who: SeededUser, chat: Chat) => oldBlock(who, chat.requestId),
	],
	[
		"an old build, with Chat v1 turned back off",
		async (who: SeededUser, chat: Chat) => {
			await chat.root.mutation(internal.chat.cutover.record, {});
			vi.stubEnv("CHAT_V1_LIVE", "false");
			await oldBlock(who, chat.requestId);
			vi.stubEnv("CHAT_V1_LIVE", "true");
		},
	],
] as const;

const standing = ({ conversationId, requestId, root }: Chat) =>
	root.run(async (ctx) => {
		const row = await ctx.db.get("xolacer_conversations", requestId);
		return {
			closedReason: row?.closedReason,
			core: (await ctx.db.get("chat_conversations", conversationId))?.status,
			expires: row?.requestExpiresAt,
			resting: row?.restingReason,
			row: row?.status,
		};
	});
const BLOCKED = { closedReason: "blocked", core: "closed", row: "closed" };

const threadFor = (
	{ t }: SeededUser,
	{ conversationId }: Pick<Chat, "conversationId">
) => t.query(api.chat.reads.thread, { conversationId });
const itemsFor = async (
	{ t }: SeededUser,
	{ conversationId }: Pick<Chat, "conversationId">
) =>
	(
		await t.query(api.chat.reads.items, {
			conversationId,
			paginationOpts: { cursor: null, numItems: 50 },
		})
	).page;
const eventsFor = async (who: SeededUser, chat: Chat) =>
	(await itemsFor(who, chat))
		.flatMap(({ event, mine }) => (event ? [{ ...event, mine }] : []))
		.reverse();
const inboxOf = async ({ t }: SeededUser) =>
	(await t.query(api.chat.reads.inbox, {})).map((row) => row.conversationId);
const pushesIn = async ({ root }: Chat) =>
	(await allScheduledCalls(root))
		.filter(({ name }) => name.endsWith("chatNotifications:send"))
		.map(({ args }) => args.type);
/** The freezes of a pair's channels on Stream, first asked first. */
const freezes = async ({ root }: Pick<Chat, "root">) =>
	(await allScheduledCalls(root))
		.filter(({ name }) => name.endsWith("xolacerChat:freezeBlocked"))
		.map(({ args }) => args);
const blockEvents = () =>
	h.capture.mock.calls
		.map(([, sent]) => sent)
		.filter(({ event }) => event === "chat_blocked");

describe.each(WAYS)("a block from %s", (_, blocks) => {
	it.each(SIDES)(
		"by the %s ends the chat in the row and the core, once, and names nobody",
		async (side) => {
			const chat = await opened();
			await blocks(chat[side], chat);
			await blocks(chat[side], chat);

			expect(await standing(chat)).toEqual(BLOCKED);
			// The seeker reads on, whoever blocked.
			expect((await eventsFor(chat.seeker, chat)).slice(1)).toEqual([
				{ kind: "ended", mine: false },
			]);
			expect(await pushesIn(chat)).toEqual(["chat_accepted"]);
			expect(blockEvents()).toEqual([
				{
					distinctId: chat[side].profileId,
					event: "chat_blocked",
					properties: {},
				},
			]);
		}
	);

	it("has the channel the pair had on Stream frozen, as part of the block itself", async () => {
		vi.useFakeTimers({ now: NOW });
		const chat = await opened();
		await chat.root.run((ctx) =>
			ctx.db.patch("xolacer_conversations", chat.requestId, {
				streamChannelId: "there",
			})
		);
		await blocks(chat.xolacer, chat);
		expect(await freezes(chat)).toEqual([{ channelId: "there", tries: 0 }]);
	});

	it("by the seeker takes the chat from its Xolacer, as if they had never been in it", async () => {
		const chat = await opened();
		await say(chat.seeker, chat, "hello");
		const [{ itemId }] = await itemsFor(chat.xolacer, chat);
		await chat.xolacer.t.mutation(api.chat.reads.markUnread, {
			conversationId: chat.conversationId,
		});
		await blocks(chat.seeker, chat);

		const stranger = await asNewUser(9, chat.root);
		const { conversationId } = chat;
		const everything = async ({ t }: SeededUser) => {
			const answers: unknown[] = [
				await t.query(api.chat.reads.thread, { conversationId }),
				await t.query(api.chat.typing.get, { conversationId }),
				await t.query(api.chat.reads.badge, {}),
				await t.query(api.chat.reads.archivedCount, {}),
				await inboxOf({ t } as SeededUser),
			];
			for (const refused of [
				() =>
					t.query(api.chat.reads.items, {
						conversationId,
						paginationOpts: { cursor: null, numItems: 5 },
					}),
				() => t.query(api.chat.reads.around, { conversationId, itemId }),
				() =>
					t.mutation(api.chat.reads.markRead, {
						conversationId,
						throughItemId: itemId,
					}),
				() =>
					t.mutation(api.chat.messages.send, {
						clientId: "late",
						conversationId,
						text: "Are you there?",
					}),
				() =>
					t.mutation(api.chat.messages.react, {
						conversationId,
						emoji: "❤️",
						itemId,
					}),
				() =>
					t.mutation(api.chat.typing.set, {
						conversationId,
						typedAt: Date.now(),
					}),
				() => t.mutation(api.chat.states.archive, { conversationId }),
				() => t.mutation(block, { conversationId }),
				() => t.mutation(end, { conversationId }),
				() => t.mutation(rest, { conversationId }),
				() => t.mutation(pickBackUp, { conversationId }),
			]) {
				answers.push(
					await refused().catch((error: { data: unknown }) => error.data)
				);
			}
			return answers;
		};
		const theirs = await everything(chat.xolacer);
		expect(theirs).toEqual(await everything(stranger));
		expect(theirs.at(-1)).toMatchObject({ code: "chat_not_found" });
	});

	it("by the Xolacer leaves the seeker reading, with nothing but a chat that ended", async () => {
		const chat = await opened();
		await say(chat.xolacer, chat, "hello");
		await blocks(chat.xolacer, chat);

		expect(await inboxOf(chat.seeker)).toEqual([chat.conversationId]);
		expect(await itemsFor(chat.seeker, chat)).toHaveLength(4);
		const thread = await threadFor(chat.seeker, chat);
		expect(thread).toMatchObject({
			composer: { state: "ended", text: "This chat has ended." },
			status: "closed",
		});
		expect(JSON.stringify(thread)).not.toMatch(SAYS_BLOCKED);
	});
});

it("tells the seeker alone whose page they can open, until they block them", async () => {
	const chat = await opened();
	const page = async (who: SeededUser) =>
		(await threadFor(who, chat))?.xolacerProfileId;
	expect(await page(chat.seeker)).toBe(chat.xolacer.profileId);
	expect(await page(chat.xolacer)).toBeUndefined();
	await act(chat.seeker, block, chat);
	expect(await page(chat.seeker)).toBeUndefined();
});

it.each(SIDES)(
	"tells only the %s who blocked that they did, and both the same of the end",
	async (side) => {
		const chat = await opened();
		expect(await threadFor(chat[side], chat)).not.toHaveProperty("youBlocked");
		await act(chat[side], block, chat);
		expect(await threadFor(chat[side], chat)).toMatchObject({
			composer: { state: "ended" },
			youBlocked: true,
		});
	}
);

describe("what the seeker is told of a Xolacer's block and of a plain end", () => {
	it("is the same", async () => {
		const told = async (how: typeof block) => {
			vi.setSystemTime(NOW);
			const chat = await opened();
			await say(chat.xolacer, chat, "hello");
			await act(chat.xolacer, how, chat);
			const { conversationId, seeker } = chat;
			const [message] = (await itemsFor(seeker, chat)).filter(
				({ type }) => type === "message"
			);
			const { itemId } = message;
			const refusals = [
				() => say(seeker, chat, "why?"),
				() => act(seeker, pickBackUp, chat),
				() => act(seeker, end, chat),
				() =>
					seeker.t.mutation(api.chat.messages.react, {
						conversationId,
						emoji: "❤️",
						itemId,
					}),
				() =>
					seeker.t.mutation(api.chat.reads.markRead, {
						conversationId,
						throughItemId: itemId,
					}),
			];
			const answers: unknown[] = [];
			for (const refused of refusals) {
				answers.push(
					await refused().catch((error: { data: unknown }) => error.data)
				);
			}
			const [row] = await seeker.t.query(api.chat.reads.inbox, {});
			return {
				answers,
				events: await eventsFor(seeker, chat),
				row: {
					...row,
					conversationId: null,
					lastItem: { ...row?.lastItem, itemId: null },
					readThrough: null,
				},
				thread: { ...(await threadFor(seeker, chat)), conversationId: null },
			};
		};
		expect(await told(block)).toEqual(await told(end));
	});
});

describe("who can block", () => {
	it.each(SIDES)("is a %s whom Xolace restricted or banned", async (side) => {
		for (const kind of ["restrict", "ban"] as const) {
			const chat = await opened();
			await chat.root.run((ctx) =>
				ctx.db.insert("moderation_restrictions", {
					by: "staff",
					createdAt: 0,
					kind,
					profileId: chat[side].profileId,
					until: kind === "restrict" ? NOW + 1000 : undefined,
				})
			);
			await act(chat[side], block, chat);
			expect(await standing(chat)).toEqual(BLOCKED);
		}
	});

	it("is a Xolacer who no longer is one, and anyone whatever became of the other", async () => {
		const demoted = await opened();
		await demoted.root.run((ctx) =>
			ctx.db.patch("users", demoted.xolacer.userId, { isXolacer: false })
		);
		await act(demoted.xolacer, block, demoted);
		expect(await standing(demoted)).toEqual(BLOCKED);

		const left = await opened();
		await left.root.run((ctx) =>
			ctx.db.patch("users", left.xolacer.userId, { accountStatus: "deleted" })
		);
		await act(left.seeker, block, left);
		expect(await standing(left)).toEqual(BLOCKED);
	});

	it("is nobody else, and nobody while Chat v1 is off", async () => {
		const chat = await opened();
		const stranger = await asNewUser(9, chat.root);
		await expectCode(() => act(stranger, block, chat), "chat_not_found");
		await expectCode(
			() =>
				chat.seeker.t.mutation(block, {
					clerkUserId: "someone_else",
					conversationId: chat.conversationId,
				}),
			"wrong_account"
		);
		vi.stubEnv("CHAT_V1_LIVE", "false");
		await expectCode(() => act(chat.seeker, block, chat), "not_live");
		expect(await standing(chat)).toMatchObject({ core: "open", row: "open" });
	});
});

describe("wherever the chat stands", () => {
	it.each(SIDES)("a %s blocks in one that rests", async (side) => {
		const chat = await opened();
		await act(chat.xolacer, rest, chat);
		await act(chat[side], block, chat);
		expect(await standing(chat)).toEqual(BLOCKED);
	});

	it.each(SIDES)(
		"a %s blocks in one that ended, which says nothing new and still takes it from the Xolacer",
		async (side) => {
			const chat = await opened();
			await act(chat.xolacer, end, chat);
			const before = await itemsFor(chat.seeker, chat);
			await act(chat[side], block, chat);
			expect(await standing(chat)).toEqual(BLOCKED);
			expect(await itemsFor(chat.seeker, chat)).toEqual(before);
			expect(await inboxOf(chat.xolacer)).toHaveLength(
				side === "seeker" ? 0 : 1
			);
		}
	);

	it.each([
		["seeker", "nobody is told", []],
		["xolacer", "the seeker is told a plain no", ["chat_declined"]],
	] as const)(
		"a second ask waiting goes with a block by the %s, for both, and %s",
		async (side, _, told) => {
			const chat = await opened();
			await act(chat.xolacer, rest, chat);
			await ask(chat);
			const pushes = await pushesIn(chat);
			await act(chat[side], block, chat);

			expect(await standing(chat)).toEqual(BLOCKED);
			for (const { t } of [chat.seeker, chat.xolacer]) {
				expect(await t.query(requests, {})).toMatchObject({
					incoming: [],
					outgoing: [],
				});
			}
			const { requestId } = chat;
			for (const answer of [accept, decline]) {
				await expectCode(
					() => chat.xolacer.t.mutation(answer, { requestId }),
					"chat_request_gone"
				);
			}
			vi.setSystemTime(NOW + 49 * 3_600_000);
			await chat.root.mutation(internal.xolacerChat.sweep, {});
			expect(await standing(chat)).toEqual(BLOCKED);
			expect(await pushesIn(chat)).toEqual([...pushes, ...told]);
		}
	);

	it("both can block the other, and each is one block", async () => {
		const chat = await opened();
		await act(chat.xolacer, block, chat);
		await act(chat.seeker, block, chat);
		expect(await inboxOf(chat.xolacer)).toEqual([]);
		expect(await inboxOf(chat.seeker)).toEqual([chat.conversationId]);
		expect(blockEvents()).toHaveLength(2);
	});

	it("neither finds or asks the other again", async () => {
		const { back, there } = await bothWays();
		await act(there.xolacer, block, there);
		for (const { t } of [there.seeker, there.xolacer]) {
			expect(await t.query(api.xolacers.roster.directory, {})).toMatchObject({
				xolacers: [],
			});
		}
		await expectCode(() => ask(there), "not_taking");
		await declare(back.seeker);
		await expectCode(() => ask(back), "not_taking");
	});
});

describe("two who are each the other's Xolacer", () => {
	it("lose both chats, and the one who blocked is out of reach in the one they asked for", async () => {
		const { back, there } = await bothWays();
		await act(there.seeker, block, there);
		expect(await standing(there)).toEqual(BLOCKED);
		expect(await standing(back)).toEqual(BLOCKED);
		// They were the seeker in `there`, and the Xolacer in `back`.
		expect((await inboxOf(there.seeker)).sort()).toEqual(
			[there.conversationId, back.conversationId].sort()
		);
		expect(await inboxOf(there.xolacer)).toEqual([back.conversationId]);
		expect(blockEvents()).toHaveLength(1);
	});

	it("have a first ask the other way go too, as a plain no", async () => {
		const chat = await opened();
		await becomeXolacer(chat.seeker);
		await declare(chat.xolacer);
		const requestId = await chat.xolacer.t.action(requestNow, {
			xolacerProfileId: chat.seeker.profileId,
		});
		const pushes = await pushesIn(chat);
		await act(chat.seeker, block, chat);
		const row = await chat.root.run((ctx) =>
			ctx.db.get("xolacer_conversations", requestId)
		);
		expect(row).toMatchObject({ closedReason: "blocked", status: "closed" });
		expect(await pushesIn(chat)).toEqual([...pushes, "chat_declined"]);
	});
});

it("frees the place the chat took on both sides", async () => {
	const chat = await opened();
	await act(chat.xolacer, block, chat);
	const open = await chat.root.run(async (ctx) =>
		(await ctx.db.query("xolacer_conversations").collect()).filter(
			({ status }) => status === "open"
		)
	);
	expect(open).toEqual([]);
});

it("takes one the Xolacer had archived out of their archive, whole pages of it", async () => {
	const chat = await opened();
	const seeker = await asNewUser(8, chat.root);
	const kept = await openChat({ seeker, xolacer: chat.xolacer });
	const archive = ({ conversationId }: Chat) =>
		chat.xolacer.t.mutation(api.chat.states.archive, { conversationId });
	await archive(kept);
	vi.setSystemTime(NOW + 1000);
	await archive(chat);
	await act(chat.seeker, block, chat);
	const { page } = await chat.xolacer.t.query(api.chat.reads.archived, {
		paginationOpts: { cursor: null, numItems: 1 },
	});
	expect(page.map((row) => row.conversationId)).toEqual([kept.conversationId]);
});

it("keeps the block when the event can't be sent", async () => {
	vi.spyOn(console, "error").mockImplementation(() => undefined);
	h.capture.mockRejectedValue(new Error("down"));
	const chat = await opened();
	await act(chat.seeker, block, chat);
	expect(await standing(chat)).toEqual(BLOCKED);
});

/** Nobody recorded who blocked, as on Stream. */
it("reads a block with nobody on record as one both ways, told to neither", async () => {
	const { back, there } = await bothWays();
	await act(there.xolacer, end, there);
	await there.root.run((ctx) =>
		ctx.db.patch("xolacer_conversations", there.requestId, {
			closedReason: "blocked",
		})
	);
	await act(back.xolacer, end, back);
	await declare(back.seeker);
	for (const chat of [there, back]) {
		await expectCode(() => ask(chat), "not_taking");
		for (const who of [chat.seeker, chat.xolacer]) {
			expect(await threadFor(who, chat)).toMatchObject({
				composer: { state: "ended" },
			});
			expect(await threadFor(who, chat)).not.toHaveProperty("youBlocked");
			expect(
				await who.t.query(api.xolacers.roster.directory, {})
			).toMatchObject({ xolacers: [] });
		}
	}
});

describe("an old build's block", () => {
	// Nothing scheduled runs until a test has it run.
	beforeEach(() => {
		vi.useFakeTimers({ now: NOW });
	});
	const settled = ({ root }: Pick<Chat, "root">) =>
		root.finishAllScheduledFunctions(vi.runAllTimers);

	/** A chat on Stream alone. */
	async function onStream(fields: Partial<Row> = {}) {
		const seeker = await asNewUser(1);
		const xolacer = await asNewUser(2, seeker.root);
		await becomeXolacer(xolacer);
		const id = await seeker.root.run((ctx) =>
			ctx.db.insert("xolacer_conversations", {
				acceptedAt: 1,
				requestedAt: 0,
				status: "open",
				streamChannelId: "there",
				userProfileId: seeker.profileId,
				xolacerProfileId: xolacer.profileId,
				...fields,
			})
		);
		const row = (rowId: Id<"xolacer_conversations"> = id) =>
			seeker.root.run((ctx) => ctx.db.get("xolacer_conversations", rowId));
		return { id, root: seeker.root, row, seeker, xolacer };
	}

	it.each<[string, Partial<Row>, string[]]>([
		["open", {}, ["there"]],
		["resting", { restingReason: "quiet", status: "resting" }, ["there"]],
		[
			"waiting",
			{
				acceptedAt: undefined,
				requestExpiresAt: 5,
				status: "requested",
				streamChannelId: undefined,
			},
			[],
		],
		["closed", { closedReason: "declined", status: "closed" }, ["there"]],
	])(
		"on a chat on Stream alone that is %s closes the row as it always has, and freezes it",
		async (_, fields, frozen) => {
			const chat = await onStream(fields);
			const before = await chat.row();
			expect(await oldBlock(chat.seeker, chat.id)).toBeNull();
			expect(await chat.row()).toEqual({
				...before,
				closedReason: "blocked",
				status: "closed",
			});
			expect((await freezes(chat)).map(({ channelId }) => channelId)).toEqual(
				frozen
			);
			// It counts in the new chat, and is told to nobody there.
			await declare(chat.seeker);
			await expectCode(() => ask(chat), "not_taking");
		}
	);

	it("closes both directions, and freezes both channels", async () => {
		const chat = await onStream();
		const back = await chat.root.run((ctx) =>
			ctx.db.insert("xolacer_conversations", {
				requestedAt: 0,
				status: "open",
				streamChannelId: "back",
				userProfileId: chat.xolacer.profileId,
				xolacerProfileId: chat.seeker.profileId,
			})
		);
		await oldBlock(chat.xolacer, chat.id);
		expect(await chat.row()).toMatchObject({ closedReason: "blocked" });
		expect(await chat.row(back)).toMatchObject({ closedReason: "blocked" });
		await settled(chat);
		expect(stream.calls.sort()).toEqual(["back", "there"]);
	});

	const freeze = internal.xolacerChat.freezeBlocked;

	it("holds though Stream fails, which the server tries again by itself", async () => {
		const logged = vi
			.spyOn(console, "error")
			.mockClear()
			.mockImplementation(() => undefined);
		const chat = await onStream();
		stream.status = 500;
		expect(await oldBlock(chat.seeker, chat.id)).toBeNull();
		expect(await chat.row()).toMatchObject({ closedReason: "blocked" });
		await chat.root.action(freeze, { channelId: "there", tries: 0 });
		expect((await freezes(chat)).at(-1)).toEqual({
			channelId: "there",
			tries: 1,
		});
		expect(logged).not.toHaveBeenCalled();

		stream.status = 200;
		stream.calls = [];
		await chat.root.action(freeze, { channelId: "there", tries: 1 });
		expect(stream.calls).toEqual(["there"]);
		expect(await freezes(chat)).toHaveLength(2);
	});

	it("waits longer each time, and after a few says so without saying whose", async () => {
		const logged = vi
			.spyOn(console, "error")
			.mockClear()
			.mockImplementation(() => undefined);
		const chat = await onStream();
		stream.status = 500;
		await oldBlock(chat.seeker, chat.id);
		for (const tries of [0, 1, 2, 3, 4]) {
			await chat.root.action(freeze, { channelId: "there", tries });
		}
		const jobs = await chat.root.run((ctx) =>
			ctx.db.system.query("_scheduled_functions").collect()
		);
		expect(
			jobs
				.filter(({ name }) => name.includes("freezeBlocked"))
				.map(({ scheduledTime }) => (scheduledTime - NOW) / 1000)
		).toEqual([0, 5, 60, 600, 3600]);
		expect(logged).toHaveBeenCalledOnce();
		expect(JSON.stringify(logged.mock.calls)).not.toContain("there");
	});

	it("freezes one channel though the other fails", async () => {
		const chat = await onStream();
		await chat.root.run((ctx) =>
			ctx.db.insert("xolacer_conversations", {
				requestedAt: 0,
				status: "open",
				streamChannelId: "back",
				userProfileId: chat.xolacer.profileId,
				xolacerProfileId: chat.seeker.profileId,
			})
		);
		await oldBlock(chat.seeker, chat.id);
		expect(await freezes(chat)).toHaveLength(2);
		stream.status = 500;
		await chat.root.action(freeze, { channelId: "there", tries: 0 });
		stream.status = 200;
		await settled(chat);
		expect(new Set(stream.calls)).toEqual(new Set(["back", "there"]));
	});

	it("is only for the two of them, and while the old chat is on", async () => {
		const chat = await onStream();
		const stranger = await asNewUser(9, chat.root);
		await expect(oldBlock(stranger, chat.id)).rejects.toThrow(
			"Conversation does not belong to this user"
		);
		vi.stubEnv("XOLACER_CHAT_ENABLED", "false");
		await expect(oldBlock(chat.seeker, chat.id)).rejects.toThrow(
			"Xolacer chat is not available"
		);
		expect(await chat.row()).toMatchObject({ status: "open" });
	});
});
