// @vitest-environment edge-runtime
import type { FunctionReturnType } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { becomeXolacer, openChat } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";
import { createConversation } from "./core/conversations";
import { blockMessage, releaseMessage } from "./core/delivery";
import { addEvent } from "./core/timeline";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
// Every message waits until a test releases or blocks it.
vi.mock("./moderation/check", async (original) => ({
	...(await original<typeof import("./moderation/check")>()),
	startCheck: () => Promise.resolve(),
}));

type Chat = Awaited<ReturnType<typeof openChat>>;

const NOW = Date.UTC(2026, 11, 25, 12);
const HOUR = 3_600_000;

let keys = 0;
async function write(who: SeededUser, { conversationId }: Chat) {
	keys += 1;
	const { itemId } = await who.t.mutation(api.chat.messages.send, {
		clientId: `key-${keys}`,
		conversationId,
		text: "Hi",
	});
	return itemId;
}
const release = ({ root }: Chat, itemId: Id<"chat_items">) =>
	root.run((ctx) => releaseMessage(ctx, itemId, Date.now()));
const block = ({ root }: Chat, itemId: Id<"chat_items">) =>
	root.run((ctx) => blockMessage(ctx, itemId, "threat"));
const say = async (who: SeededUser, chat: Chat) =>
	release(chat, await write(who, chat));
const readAll = async (who: SeededUser, { conversationId }: Chat) => {
	const { readThrough } = await rowOf(who);
	if (readThrough) {
		await who.t.mutation(api.chat.reads.markRead, {
			conversationId,
			throughItemId: readThrough.itemId,
		});
	}
};

const happens = (
	{ conversationId, root, xolacer }: Chat,
	kind: "ended" | "rested"
) =>
	root.run((ctx) =>
		addEvent(ctx, {
			conversationId,
			event: { actorProfileId: xolacer.profileId, kind },
			fallbackText: kind,
			now: Date.now(),
		})
	);

const archive = ({ t }: SeededUser, { conversationId }: Chat) =>
	t.mutation(api.chat.states.archive, { conversationId });

const unarchive = ({ t }: SeededUser, { conversationId }: Chat) =>
	t.mutation(api.chat.states.unarchive, { conversationId });

const pageOf = (
	{ t }: SeededUser,
	numItems = 10,
	cursor: string | null = null
) => t.query(api.chat.reads.archived, { paginationOpts: { cursor, numItems } });

const ids = (rows: { conversationId: string }[]) =>
	rows.map(({ conversationId }) => conversationId);

/** Where this person finds their chats, and how many the Archived row says there are. */
const listsOf = async (who: SeededUser) => ({
	archived: ids((await pageOf(who)).page),
	count: (await who.t.query(api.chat.reads.archivedCount, {})).count,
	inbox: ids(await who.t.query(api.chat.reads.inbox, {})),
});
const inArchive = ({ conversationId }: Chat) => ({
	archived: [conversationId],
	count: 1,
	inbox: [],
});
const inInbox = ({ conversationId }: Chat) => ({
	archived: [],
	count: 0,
	inbox: [conversationId],
});

type Row = FunctionReturnType<typeof api.chat.reads.inbox>[number];
/** The first in their list. */
const rowOf = async ({ t }: SeededUser) =>
	(await t.query(api.chat.reads.inbox, {}))[0] as Row;

beforeEach(() => {
	vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

describe("their list", () => {
	it("puts the chat something last happened in first", async () => {
		const first = await openChat();
		const { root, seeker } = first;
		const other = await asNewUser(3, root);
		await becomeXolacer(other);
		vi.advanceTimersByTime(HOUR);
		const second = await openChat({ seeker, xolacer: other });
		const order = async () =>
			ids(await seeker.t.query(api.chat.reads.inbox, {}));
		const [older, newer] = [first.conversationId, second.conversationId];
		expect(await order()).toEqual([newer, older]);
		vi.advanceTimersByTime(HOUR);
		await say(seeker, first);
		expect(await order()).toEqual([older, newer]);
		vi.advanceTimersByTime(HOUR);
		await happens(second, "rested");
		expect(await order()).toEqual([newer, older]);
	});
});

describe("an archived chat", () => {
	it("leaves only the list of who archived it", async () => {
		const chat = await openChat();
		await archive(chat.seeker, chat);
		expect(await listsOf(chat.seeker)).toEqual(inArchive(chat));
		expect(await listsOf(chat.xolacer)).toEqual(inInbox(chat));
	});

	it("comes back to the top as a message from the other person is released", async () => {
		const chat = await openChat();
		await archive(chat.seeker, chat);
		await say(chat.xolacer, chat);
		expect(await listsOf(chat.seeker)).toEqual(inInbox(chat));
	});

	it.each<[string, (chat: Chat) => Promise<unknown>]>([
		["it rests", (chat) => happens(chat, "rested")],
		["it ends", (chat) => happens(chat, "ended")],
		["they write in it themselves", (chat) => say(chat.seeker, chat)],
		["a message to them is held", (chat) => write(chat.xolacer, chat)],
		[
			"a message to them is held, then blocked",
			async (chat) => block(chat, await write(chat.xolacer, chat)),
		],
		[
			"a message to them was held, and the chat ended first",
			async (chat) => {
				const held = await write(chat.xolacer, chat);
				await chat.xolacer.t.mutation(api.xolacers.lifecycle.end, {
					conversationId: chat.conversationId,
				});
				await release(chat, held);
			},
		],
		["it is archived again", (chat) => archive(chat.seeker, chat)],
	])("stays when %s", async (_, change) => {
		const chat = await openChat();
		await archive(chat.seeker, chat);
		vi.advanceTimersByTime(HOUR);
		await change(chat);
		expect(await listsOf(chat.seeker)).toEqual(inArchive(chat));
	});

	it("comes back for a message that was already held as they archived it", async () => {
		const chat = await openChat();
		const itemId = await write(chat.xolacer, chat);
		await archive(chat.seeker, chat);
		await release(chat, itemId);
		expect(await listsOf(chat.seeker)).toEqual(inInbox(chat));
	});

	it("comes back when they take it out", async () => {
		const chat = await openChat();
		await archive(chat.seeker, chat);
		await unarchive(chat.seeker, chat);
		expect(await listsOf(chat.seeker)).toEqual(inInbox(chat));
	});
});

describe("archiving a chat as their phone showed it", () => {
	/** From its row, as it was then. */
	const archiveAs = (who: SeededUser, chat: Chat, row: Row) =>
		who.t.mutation(api.chat.states.archive, {
			conversationId: chat.conversationId,
			seenItemId: row.readThrough?.itemId ?? null,
		});

	it.each<[string, (chat: Chat) => Promise<unknown>]>([
		["all of it was read", () => Promise.resolve()],
		["something in it was unread", (chat) => say(chat.xolacer, chat)],
	])(
		"leaves it where it is for a message they haven't seen, when %s",
		async (_, before) => {
			const chat = await openChat();
			await before(chat);
			const row = await rowOf(chat.seeker);
			await say(chat.xolacer, chat);
			await archiveAs(chat.seeker, chat, row);
			expect(await listsOf(chat.seeker)).toEqual(inInbox(chat));
			// They see it now, and archive it all the same.
			await archiveAs(chat.seeker, chat, await rowOf(chat.seeker));
			expect(await listsOf(chat.seeker)).toEqual(inArchive(chat));
		}
	);

	it.each<[string, (chat: Chat) => Promise<unknown>]>([
		["a message to them is held", (chat) => write(chat.xolacer, chat)],
		[
			"a message to them is blocked",
			async (chat) => block(chat, await write(chat.xolacer, chat)),
		],
		["it rests", (chat) => happens(chat, "rested")],
		[
			"they mark it unread on another phone",
			({ conversationId, seeker }) =>
				seeker.t.mutation(api.chat.reads.markUnread, { conversationId }),
		],
		["one of their own goes out", (chat) => say(chat.seeker, chat)],
	])("archives it though %s meanwhile", async (_, change) => {
		const chat = await openChat();
		await say(chat.xolacer, chat);
		await readAll(chat.seeker, chat);
		const row = await rowOf(chat.seeker);
		await change(chat);
		await archiveAs(chat.seeker, chat, row);
		expect(await listsOf(chat.seeker)).toEqual(inArchive(chat));
	});

	it("can archive one where a message was let through after a later one", async () => {
		const chat = await openChat();
		const held = await write(chat.xolacer, chat);
		await say(chat.xolacer, chat);
		await release(chat, held);
		await archiveAs(chat.seeker, chat, await rowOf(chat.seeker));
		expect(await listsOf(chat.seeker)).toEqual(inArchive(chat));
	});
});

describe("what the open chat's menu goes by", () => {
	it("is whether they archived or muted it", async () => {
		const { conversationId, seeker, xolacer } = await openChat();
		const stateOf = ({ t }: SeededUser) =>
			t.query(api.chat.states.get, { conversationId });
		expect(await stateOf(seeker)).toEqual({ archived: false });
		await seeker.t.mutation(api.chat.states.archive, { conversationId });
		await seeker.t.mutation(api.chat.states.mute, {
			conversationId,
			duration: "always",
		});
		expect(await stateOf(seeker)).toEqual({ archived: true, mute: {} });
		expect(await stateOf(xolacer)).toEqual({ archived: false });
		const stranger = await asNewUser(3, seeker.root);
		expect(await stateOf(stranger)).toBeNull();
	});
});

describe("the archived pages", () => {
	/** A chat of this person's with nobody else in it, last active `at`. */
	const chatOf = ({ profileId, root }: SeededUser, at: number) =>
		root.run((ctx) =>
			createConversation(ctx, {
				kind: "xolacer_chat",
				members: [{ nameShown: "Me", profileId, role: "seeker" }],
				now: at,
				postingPolicy: "members",
			})
		);
	const archiveAt = async (
		who: SeededUser,
		conversationId: Id<"chat_conversations">,
		at: number
	) => {
		vi.setSystemTime(at);
		await who.t.mutation(api.chat.states.archive, { conversationId });
	};

	it("hold each chat once, the last archived first, and as many as are counted", async () => {
		const who = await asNewUser(1);
		const [a, b, c, left] = [
			await chatOf(who, 4),
			await chatOf(who, 3),
			await chatOf(who, 2),
			await chatOf(who, 1),
		];
		for (const [n, id] of [b, left, a, c].entries()) {
			await archiveAt(who, id, NOW + n);
		}
		await who.root.run(async (ctx) => {
			const members = await ctx.db.query("chat_members").collect();
			const member = members.find((m) => m.conversationId === left);
			await ctx.db.patch("chat_members", member?._id as never, {
				state: "left",
			});
		});

		const first = await pageOf(who, 1);
		// One they have seen goes, and one is archived, before they scroll on.
		await who.t.mutation(api.chat.states.unarchive, { conversationId: c });
		await archiveAt(who, await chatOf(who, 5), NOW + 10);
		const rest = await pageOf(who, 10, first.continueCursor);

		expect(ids([...first.page, ...rest.page])).toEqual([c, a, b]);
		expect(rest.isDone).toBe(true);
		const { count } = await who.t.query(api.chat.reads.archivedCount, {});
		expect(count).toBe((await pageOf(who)).page.length);
		expect(count).toBe(3);
	});

	it("take no place among the 200 chats of the inbox", async () => {
		const who = await asNewUser(1);
		const all: Id<"chat_conversations">[] = [];
		for (let n = 0; n <= 200; n++) {
			all.push(await chatOf(who, n));
		}
		const oldest = all[0] as Id<"chat_conversations">;
		const inbox = async () => ids(await who.t.query(api.chat.reads.inbox, {}));
		expect(await inbox()).not.toContain(oldest);
		await archiveAt(who, all[200] as Id<"chat_conversations">, NOW);
		expect(await inbox()).toContain(oldest);
		expect(await inbox()).toHaveLength(200);
	});
});

describe("a muted chat", () => {
	it.each([
		["hour", { until: NOW + HOUR }],
		["eight_hours", { until: NOW + 8 * HOUR }],
		["week", { until: NOW + 7 * 24 * HOUR }],
		["always", {}],
	] as const)(
		"stays muted for: %s, by the server's clock, and only its own person can tell",
		async (duration, mute) => {
			const { conversationId, seeker, xolacer } = await openChat();
			await seeker.t.mutation(api.chat.states.mute, {
				conversationId,
				duration,
			});
			expect((await rowOf(seeker)).mute).toEqual(mute);
			expect(await rowOf(xolacer)).not.toHaveProperty("mute");

			await seeker.t.mutation(api.chat.states.mute, {
				conversationId,
				duration: null,
			});
			expect(await rowOf(seeker)).not.toHaveProperty("mute");
		}
	);
});
