// @vitest-environment edge-runtime
import type { ConvexError } from "convex/values";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { deleteAccounts } from "../test/deletion.helpers";
import { expectCode, openChat } from "../test/fixtures.helpers";
import { makeIdentity, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";
import { releaseMessage } from "./core/delivery";
import { writeEdit } from "./core/edits";

vi.mock("../lib/aggregates", () => aggregatesMock());
// The eager glob below loads the modules before this file's own imports are ready.
vi.mock("../lib/pushNotifications", async (original) =>
	(await import("../test/mocks.helpers")).pushNotificationsMock(original)
);
vi.mock("../lib/rateLimits", async () =>
	(await import("../test/mocks.helpers")).rateLimiterMock()
);

type Chat = Awaited<ReturnType<typeof openChat>>;

async function releasedIn({ root }: Chat) {
	const item = await root.run((ctx) =>
		ctx.db
			.query("chat_items")
			.filter((q) => q.eq(q.field("state"), "released"))
			.filter((q) => q.eq(q.field("type"), "message"))
			.first()
	);
	if (!item) {
		throw new Error("The chat has no released message");
	}
	return item._id;
}

const anEditIn = async (chat: Chat) => {
	const itemId = await releasedIn(chat);
	return await chat.root.run(async (ctx) => {
		const item = await ctx.db.get("chat_items", itemId);
		if (!item) {
			throw new Error("The message is gone");
		}
		return await writeEdit(ctx, item, { now: Date.now(), text: "Edited" });
	});
};

/** A valid call to each public function in `convex/chat/`, `status` apart. */
const CALLS: Record<
	string,
	(t: SeededUser["t"], chat: Chat) => Promise<unknown>
> = {
	"messages.dropEdit": async (t, chat) =>
		t.mutation(api.chat.messages.dropEdit, {
			conversationId: chat.conversationId,
			editId: await anEditIn(chat),
			itemId: await releasedIn(chat),
		}),
	"messages.edit": async (t, chat) =>
		t.mutation(api.chat.messages.edit, {
			conversationId: chat.conversationId,
			itemId: await releasedIn(chat),
			text: "Edited",
		}),
	"messages.react": async (t, chat) =>
		t.mutation(api.chat.messages.react, {
			conversationId: chat.conversationId,
			emoji: "❤️",
			itemId: await releasedIn(chat),
		}),
	"messages.remove": async (t, chat) =>
		t.mutation(api.chat.messages.remove, {
			conversationId: chat.conversationId,
			itemId: await releasedIn(chat),
		}),
	"messages.send": (t, { conversationId }) =>
		t.mutation(api.chat.messages.send, {
			clientId: "c1",
			conversationId,
			text: "Hi",
		}),
	"reads.archived": (t) =>
		t.query(api.chat.reads.archived, {
			paginationOpts: { cursor: null, numItems: 10 },
		}),
	"reads.archivedCount": (t) => t.query(api.chat.reads.archivedCount, {}),
	"reads.around": async (t, { conversationId, root }) => {
		const item = await root.run((ctx) => ctx.db.query("chat_items").first());
		if (!item) {
			throw new Error("The chat has no item");
		}
		return t.query(api.chat.reads.around, { conversationId, itemId: item._id });
	},
	"reads.badge": (t) => t.query(api.chat.reads.badge, {}),
	"reads.inbox": (t) => t.query(api.chat.reads.inbox, {}),
	"reads.items": (t, { conversationId }) =>
		t.query(api.chat.reads.items, {
			conversationId,
			paginationOpts: { cursor: null, numItems: 10 },
		}),
	"reads.markRead": async (t, { conversationId, root }) => {
		const item = await root.run((ctx) => ctx.db.query("chat_items").first());
		if (!item) {
			throw new Error("The chat has no item");
		}
		await t.mutation(api.chat.reads.markRead, {
			conversationId,
			throughItemId: item._id,
		});
	},
	"reads.markUnread": (t, { conversationId }) =>
		t.mutation(api.chat.reads.markUnread, { conversationId }),
	"reads.thread": (t, { conversationId }) =>
		t.query(api.chat.reads.thread, { conversationId }),
	// By the other of the two: nobody reports what they wrote.
	"reports.reportItem": async (_, chat) =>
		chat.xolacer.t.action(api.chat.reports.reportItem, {
			alsoBlock: false,
			clientId: "r1",
			conversationId: chat.conversationId,
			itemId: await releasedIn(chat),
			reason: "harassment",
		}),
	"reports.reportPerson": (t, { conversationId }) =>
		t.action(api.chat.reports.reportPerson, {
			alsoBlock: false,
			clientId: "r2",
			conversationId,
			reason: "harassment",
		}),
	"settings.get": (t) => t.query(api.chat.settings.get, {}),
	"settings.intro": (t) => t.query(api.chat.settings.intro, {}),
	"settings.introSeen": (t) =>
		t.mutation(api.chat.settings.introSeen, {
			clerkUserId: makeIdentity(1).subject,
		}),
	"settings.setReadReceipts": (t) =>
		t.mutation(api.chat.settings.setReadReceipts, { on: true }),
	"states.archive": (t, { conversationId }) =>
		t.mutation(api.chat.states.archive, { conversationId }),
	"states.get": (t, { conversationId }) =>
		t.query(api.chat.states.get, { conversationId }),
	"states.mute": (t, { conversationId }) =>
		t.mutation(api.chat.states.mute, { conversationId, duration: "hour" }),
	"states.unarchive": (t, { conversationId }) =>
		t.mutation(api.chat.states.unarchive, { conversationId }),
	"typing.get": (t, { conversationId }) =>
		t.query(api.chat.typing.get, { conversationId }),
	"typing.set": (t, { conversationId }) =>
		t.mutation(api.chat.typing.set, { conversationId, typedAt: 0 }),
};

const modules = import.meta.glob<Record<string, unknown>>(
	["./*.ts", "!./*.test.ts"],
	{ eager: true }
);

const publicFunctions = Object.entries(modules).flatMap(([file, module]) =>
	Object.entries(module)
		.filter(([, fn]) => (fn as { isPublic?: boolean }).isPublic)
		.map(([name]) => `${file.slice("./".length, -".ts".length)}.${name}`)
);

beforeEach(() => {
	vi.useFakeTimers({ now: Date.UTC(2026, 11, 25, 12), toFake: ["Date"] });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

/** What a ban doesn't stop: getting help, and taking back what they said. */
const STILL = new Set([
	"messages.remove",
	"reports.reportItem",
	"reports.reportPerson",
]);

it("answers all that it did, but for writing, once the other person's account is deleted", async () => {
	const chat = await openChat();
	const { root, seeker, xolacer } = chat;
	for (const { t } of [seeker, xolacer]) {
		const { itemId } = await t.mutation(api.chat.messages.send, {
			clientId: "c0",
			conversationId: chat.conversationId,
			text: "Hello",
		});
		await root.run((ctx) => releaseMessage(ctx, itemId, Date.now()));
	}
	await deleteAccounts(xolacer);
	const refused: Record<string, string> = {};
	// The one that is made by the other of the two has nobody to make it.
	const { "reports.reportItem": _, ...calls } = CALLS;
	for (const [name, call] of Object.entries(calls)) {
		try {
			await call(seeker.t, chat);
		} catch (error) {
			refused[name] = (error as ConvexError<{ code: string }>).data.code;
		}
	}
	expect(refused).toEqual({
		"messages.edit": "ended",
		"messages.react": "ended",
		"messages.send": "ended",
	});
});

describe("someone Xolace banned", () => {
	it("finds nothing in any query, and is refused by all the rest but what keeps people safe", async () => {
		const chat = await openChat();
		const { root, t } = chat.seeker;
		const { itemId } = await t.mutation(api.chat.messages.send, {
			clientId: "c0",
			conversationId: chat.conversationId,
			text: "Hello",
		});
		await root.run(async (ctx) => {
			await releaseMessage(ctx, itemId, Date.now());
			await ctx.db.insert("moderation_restrictions", {
				by: "staff",
				createdAt: 0,
				kind: "ban",
				profileId: chat.seeker.profileId,
			});
		});
		const answers: Record<string, unknown> = {};
		for (const [name, call] of Object.entries(CALLS)) {
			const [file, fn] = name.split(".");
			const isQuery = Object.entries(modules).some(
				([path, module]) =>
					path === `./${file}.ts` &&
					(module[fn as string] as { isQuery?: boolean }).isQuery
			);
			if (isQuery) {
				answers[name] = await call(t, chat);
			} else if (!STILL.has(name)) {
				await expectCode(() => call(t, chat), "banned");
			}
		}
		const nothing = { continueCursor: "", isDone: true, page: [] };
		expect(answers).toEqual({
			"reads.archived": nothing,
			"reads.archivedCount": { count: 0 },
			"reads.around": null,
			"reads.badge": { unread: 0 },
			"reads.inbox": [],
			"reads.items": nothing,
			"reads.thread": null,
			"settings.get": { readReceipts: true },
			"settings.intro": { hadOldChats: false, seen: true },
			"states.get": null,
			"typing.get": null,
		});
		for (const name of STILL) {
			await CALLS[name]?.(t, chat);
		}
		expect(await t.query(api.chat.reads.status, {})).toEqual({
			banned: true,
			live: true,
		});
		// The other one has all they had.
		expect(await chat.xolacer.t.query(api.chat.reads.inbox, {})).toHaveLength(
			1
		);
		expect(await chat.xolacer.t.query(api.chat.reads.status, {})).toEqual({
			live: true,
		});
	});
});

describe("the CHAT_V1_LIVE switch", () => {
	it("is checked below for every public chat function", () => {
		expect(publicFunctions.sort()).toEqual(
			["reads.status", ...Object.keys(CALLS)].sort()
		);
	});

	it("off, refuses everything but status with not_live, and on lets it through", async () => {
		const chat = await openChat();
		const { root, t } = chat.seeker;
		const { itemId } = await t.mutation(api.chat.messages.send, {
			clientId: "c0",
			conversationId: chat.conversationId,
			text: "Hello",
		});
		await root.run((ctx) => releaseMessage(ctx, itemId, Date.now()));
		for (const call of Object.values(CALLS)) {
			await call(t, chat);
		}
		expect(await t.query(api.chat.reads.status, {})).toEqual({ live: true });

		vi.stubEnv("CHAT_V1_LIVE", "false");

		for (const call of Object.values(CALLS)) {
			await expectCode(() => call(t, chat), "not_live");
		}
		expect(await t.query(api.chat.reads.status, {})).toEqual({ live: false });
	});
});
