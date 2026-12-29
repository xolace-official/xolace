// @vitest-environment edge-runtime
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import type { FunctionReturnType } from "convex/server";
import type { ConvexError } from "convex/values";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { deleteAccounts } from "../test/deletion.helpers";
import { openChat as openPlainChat } from "../test/fixtures.helpers";
import type { SeededUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";
import { blockMessage, messageById, releaseMessage } from "./core/delivery";
import { blockEdit } from "./core/edits";
import { givePrivateCard } from "./core/timeline";

vi.mock("../lib/pushNotifications", async (original) =>
	(await import("../test/mocks.helpers")).pushNotificationsMock(original)
);
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../presence", async (original) => ({
	...(await original<typeof import("../presence")>()),
	presentProfileIds: async () => new Set(),
}));
vi.mock("../revenuecat", async () =>
	(await import("../test/mocks.helpers")).revenuecatMock()
);
// A sent message stays held for its check.
vi.mock("./moderation/check", async (original) => ({
	...(await original<typeof import("./moderation/check")>()),
	startCheck: () => Promise.resolve(),
}));

type Chat = Awaited<ReturnType<typeof openPlainChat>>;
type ItemsPage = FunctionReturnType<typeof api.chat.reads.items>;

/** An open chat whose sends count against the real limits: they mustn't tell anything either. */
async function openChat() {
	const chat = await openPlainChat();
	registerRateLimiter(chat.root);
	return chat;
}

/** The whole timeline as it is served, page by page. */
async function pagesOf(
	{ t }: SeededUser,
	{ conversationId }: Chat,
	numItems: number
) {
	const ask = (cursor: string | null): Promise<ItemsPage> =>
		t.query(api.chat.reads.items, {
			conversationId,
			paginationOpts: { cursor, numItems },
		});
	let last = await ask(null);
	const pages = [last];
	while (!last.isDone) {
		last = await ask(last.continueCursor);
		pages.push(last);
	}
	return pages;
}

/** Every public chat query, asked as a phone does. A new one fails below until it is here. */
const ASKED: Record<string, (who: SeededUser, chat: Chat) => Promise<unknown>> =
	{
		"reads.archived": ({ t }) =>
			t.query(api.chat.reads.archived, {
				paginationOpts: { cursor: null, numItems: 10 },
			}),
		"reads.archivedCount": ({ t }) => t.query(api.chat.reads.archivedCount, {}),
		"reads.around": async (who, chat) => {
			const pages = await pagesOf(who, chat, 50);
			const items = pages.flatMap(({ page }) => page);
			return await Promise.all(
				items.map(({ itemId }) =>
					who.t.query(api.chat.reads.around, {
						conversationId: chat.conversationId,
						itemId,
					})
				)
			);
		},
		"reads.badge": async ({ t }, { conversationId }) => [
			await t.query(api.chat.reads.badge, {}),
			await t.query(api.chat.reads.badge, { except: conversationId }),
		],
		"reads.inbox": ({ t }) => t.query(api.chat.reads.inbox, {}),
		"reads.items": async (who, chat) => [
			await pagesOf(who, chat, 1),
			await pagesOf(who, chat, 3),
			await pagesOf(who, chat, 50),
		],
		"reads.status": ({ t }) => t.query(api.chat.reads.status, {}),
		"reads.thread": ({ t }, { conversationId }) =>
			t.query(api.chat.reads.thread, { conversationId }),
		"settings.get": ({ t }) => t.query(api.chat.settings.get, {}),
		"settings.intro": ({ t }) => t.query(api.chat.settings.intro, {}),
		"states.get": ({ t }, { conversationId }) =>
			t.query(api.chat.states.get, { conversationId }),
		"typing.get": ({ t }, { conversationId }) =>
			t.query(api.chat.typing.get, { conversationId }),
		"xolacers/ratings.mine": ({ t }, { conversationId }) =>
			t.query(api.xolacers.ratings.mine, { conversationId }),
		"xolacers/requests.requests": ({ t }) =>
			t.query(api.xolacers.requests.requests, {}),
		"xolacers/roster.directory": ({ t }) =>
			t.query(api.xolacers.roster.directory, {}),
		"xolacers/roster.profile": async ({ t }, { seeker, xolacer }) => [
			await t.query(api.xolacers.roster.profile, {
				xolacerProfileId: seeker.profileId,
			}),
			await t.query(api.xolacers.roster.profile, {
				xolacerProfileId: xolacer.profileId,
			}),
		],
	};

const modules = import.meta.glob<Record<string, unknown>>(
	[
		"./*.ts",
		"../xolacers/{lifecycle,ratings,requests,roster}.ts",
		"!./*.test.ts",
	],
	{ eager: true }
);
const PATH = /^\.+\/(.+)\.ts$/;
const publicQueries = Object.entries(modules).flatMap(([file, module]) =>
	Object.entries(module)
		.filter(([, fn]) => {
			const { isPublic, isQuery } = fn as Record<string, unknown>;
			return isPublic && isQuery;
		})
		.map(([name]) => `${file.replace(PATH, "$1")}.${name}`)
);

/** The rows a live query reads beside the messages. A change to one runs it again. */
const rowsBeside = ({ root }: Chat) =>
	root.run(async (ctx: MutationCtx) => ({
		conversations: await ctx.db.query("chat_conversations").collect(),
		members: await ctx.db.query("chat_members").collect(),
		reactions: await ctx.db.query("chat_reactions").collect(),
		states: await ctx.db.query("chat_states").collect(),
		typing: await ctx.db.query("chat_typing").collect(),
	}));

let keys = 0;
/** What `send` answers. */
function sendAs(
	who: SeededUser,
	{ conversationId }: Chat,
	quoteOf?: Id<"chat_items">
) {
	keys += 1;
	return who.t.mutation(api.chat.messages.send, {
		clientId: `key-${keys}`,
		conversationId,
		quoteOf,
		text: "Hi",
	});
}
const write = async (...message: Parameters<typeof sendAs>) =>
	(await sendAs(...message)).itemId;

/** What each send answers, up to and with the refusal for sending too fast. */
async function sendUntilRefused(who: SeededUser, chat: Chat) {
	const answers: unknown[] = [];
	for (let sent = 0; sent < 100; sent++) {
		try {
			answers.push(await sendAs(who, chat));
		} catch (error) {
			return [...answers, (error as ConvexError<{ code: string }>).data];
		}
	}
	throw new Error("Nothing refused a hundred sends");
}

const release = ({ root }: Chat, itemId: Id<"chat_items">) =>
	root.run((ctx) => releaseMessage(ctx, itemId, Date.now()));

/** What a phone is told by all of `ASKED`, by name. */
async function toldTo(who: SeededUser, chat: Chat) {
	const answers: Record<string, unknown> = {};
	for (const [name, ask] of Object.entries(ASKED)) {
		answers[name] = await ask(who, chat);
	}
	return answers;
}

/**
 * Ids and times differ between two chats whatever happened in them. So does a cursor: here it
 * spells out the row it stands at, which the real server encrypts.
 */
const OWN_TO_A_CHAT = new Set([
	"clientId",
	"continueCursor",
	"conversationId",
	"createdAt",
	"itemId",
	"lastItemAt",
	"until",
]);
const withoutIdsAndTimes = (told: unknown): unknown =>
	JSON.parse(
		JSON.stringify(told, (key, value) =>
			OWN_TO_A_CHAT.has(key) ? undefined : value
		)
	);

/** The seeker changes the last message that everyone has. Held, until it is blocked. */
async function edit({ conversationId, root, seeker }: Chat) {
	const items = await root.run((ctx) => ctx.db.query("chat_items").collect());
	const itemId = items
		.filter(
			(item) =>
				item.state === "released" && item.authorProfileId === seeker.profileId
		)
		.at(-1)?._id as Id<"chat_items">;

	await seeker.t.mutation(api.chat.messages.edit, {
		conversationId,
		itemId,
		text: "Something else",
	});
	const [open] = await root.run((ctx) =>
		ctx.db
			.query("chat_edits")
			.withIndex("by_item_and_open", (q) =>
				q.eq("itemId", itemId).eq("open", true)
			)
			.collect()
	);
	return { conversationId, editId: open?._id as Id<"chat_edits">, itemId };
}
const blockEdits = ({ root }: Chat) =>
	root.run(async (ctx) => {
		for (const { _id } of await ctx.db.query("chat_edits").collect()) {
			await blockEdit(ctx, _id, "threat");
		}
	});

/** What only the seeker may ever know of. */
const KEPT_FROM_OTHERS: Record<string, (chat: Chat) => Promise<unknown>> = {
	"a blocked edit": async (chat) => {
		await edit(chat);
		await blockEdits(chat);
	},
	"a blocked message": async (chat) => {
		const itemId = await write(chat.seeker, chat);
		await chat.root.run((ctx) => blockMessage(ctx, itemId, "threat"));
	},
	"a blocked message with a card beside it": async (chat) => {
		const itemId = await write(chat.seeker, chat);
		await chat.root.run((ctx) => blockMessage(ctx, itemId, "threat"));
		await giveCard(chat, itemId);
	},
	"a card beside a message they have": async (chat) => {
		const { page } = await chat.seeker.t.query(api.chat.reads.items, {
			conversationId: chat.conversationId,
			paginationOpts: { cursor: null, numItems: 1 },
		});
		await giveCard(chat, page[0]?.itemId as Id<"chat_items">);
	},
	"a deleted message they never had": async ({ conversationId, ...chat }) => {
		for (const outcome of ["held", "blocked"]) {
			const itemId = await write(chat.seeker, { ...chat, conversationId });
			if (outcome === "blocked") {
				await chat.root.run((ctx) => blockMessage(ctx, itemId, "threat"));
			}
			await chat.seeker.t.mutation(api.chat.messages.remove, {
				conversationId,
				itemId,
			});
		}
	},
	"a held edit": edit,
	"a held message": (chat) => write(chat.seeker, chat),
	"a held reply": async (chat) => {
		const { page } = await chat.xolacer.t.query(api.chat.reads.items, {
			conversationId: chat.conversationId,
			paginationOpts: { cursor: null, numItems: 1 },
		});
		await write(chat.seeker, chat, page[0]?.itemId);
	},
	"all the blocked messages one person may send": async (chat) => {
		for (let sent = 0; sent < 18; sent++) {
			const itemId = await write(chat.seeker, chat);
			await chat.root.run((ctx) => blockMessage(ctx, itemId, "threat"));
		}
	},
	"an edit given up": async (chat) => {
		await chat.seeker.t.mutation(api.chat.messages.dropEdit, await edit(chat));
	},
};

const giveCard = ({ root, seeker }: Chat, itemId: Id<"chat_items">) =>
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
	});

beforeEach(() => {
	vi.useFakeTimers({ now: Date.UTC(2026, 11, 25, 12), toFake: ["Date"] });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

describe("what the other person's phone is told", () => {
	it("is asked below of every public chat query", () => {
		expect(publicQueries.sort()).toEqual(Object.keys(ASKED).sort());
	});

	it.each([
		["held", "in their list"],
		["blocked", "in their list"],
		["held", "archived"],
		["blocked", "archived"],
	])(
		"stays exactly the same as a message is sent, and one is edited, and both are %s, with the chat %s",
		async (outcome, place) => {
			const chat = await openChat();
			const { root, seeker, xolacer } = chat;
			for (const who of [seeker, xolacer, seeker, seeker]) {
				await release(chat, await write(who, chat));
			}
			// One of the other person's own is still held.
			await write(xolacer, chat);
			if (place === "archived") {
				await xolacer.t.mutation(api.chat.states.archive, {
					conversationId: chat.conversationId,
				});
			}
			await seeker.t.mutation(api.chat.typing.set, {
				conversationId: chat.conversationId,
				typedAt: Date.now(),
			});

			const told = async (): Promise<Record<string, unknown>> => ({
				...(await toldTo(xolacer, chat)),
				released: (
					await root.run((ctx) => ctx.db.query("chat_items").collect())
				).filter(({ state }) => state === "released"),
				rows: await rowsBeside(chat),
			});
			const before = await told();
			expect(before["typing.get"]).not.toBeNull();

			vi.advanceTimersByTime(1000);
			const itemId = await write(seeker, chat);
			if (outcome === "blocked") {
				await root.run((ctx) => blockMessage(ctx, itemId, "threat"));
			}
			await edit(chat);
			if (outcome === "blocked") {
				await blockEdits(chat);
			}
			expect(await told()).toEqual(before);
		}
	);

	it.each(Object.keys(KEPT_FROM_OTHERS))(
		"is the same afterwards as in a chat without %s",
		async (kept) => {
			/** All they are told once the chat has gone on, their own next send's answer too. */
			const goesOn = async (between?: (chat: Chat) => Promise<unknown>) => {
				const chat = await openChat();
				const { seeker, xolacer } = chat;
				await release(chat, await write(xolacer, chat));
				await release(chat, await write(seeker, chat));
				await between?.(chat);
				await release(chat, await write(seeker, chat));
				const next = await toldTo(xolacer, chat);
				const answer = await sendAs(xolacer, chat);
				await release(chat, answer.itemId);
				return withoutIdsAndTimes([
					next,
					answer,
					await toldTo(xolacer, chat),
					await sendUntilRefused(xolacer, chat),
				]);
			};
			expect(await goesOn(KEPT_FROM_OTHERS[kept])).toEqual(await goesOn());
		}
	);

	it.each(["a held edit", "a held message", "a blocked message"])(
		"is the same after the seeker's account is deleted as in a chat without %s",
		async (kept) => {
			const afterDeletion = async (
				between?: (chat: Chat) => Promise<unknown>
			) => {
				vi.setSystemTime(Date.UTC(2026, 11, 25, 12));
				const chat = await openChat();
				await release(chat, await write(chat.xolacer, chat));
				await release(chat, await write(chat.seeker, chat));
				await between?.(chat);
				await deleteAccounts(chat.seeker);
				const told = await toldTo(chat.xolacer, chat);
				expect(told["reads.thread"]).toMatchObject({ status: "closed" });
				return withoutIdsAndTimes(told);
			};
			expect(await afterDeletion(KEPT_FROM_OTHERS[kept])).toEqual(
				await afterDeletion()
			);
		}
	);

	it("stays exactly the same as someone archives, mutes and marks the chat as unread", async () => {
		const chat = await openChat();
		const { conversationId, seeker, xolacer } = chat;
		await release(chat, await write(seeker, chat));
		await release(chat, await write(xolacer, chat));
		const before = await toldTo(xolacer, chat);
		await seeker.t.mutation(api.chat.states.archive, { conversationId });
		await seeker.t.mutation(api.chat.states.mute, {
			conversationId,
			duration: "hour",
		});
		await seeker.t.mutation(api.chat.reads.markUnread, { conversationId });
		expect(await toldTo(xolacer, chat)).toEqual(before);
	});
});
