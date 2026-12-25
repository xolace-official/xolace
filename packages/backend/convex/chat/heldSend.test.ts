// @vitest-environment edge-runtime
import type { FunctionReturnType } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";
import { openChat } from "../test/fixtures.helpers";
import type { SeededUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";
import { blockMessage, releaseMessage } from "./core/delivery";

vi.mock("../lib/aggregates", () => aggregatesMock());
// The eager glob below loads the modules before this file's own imports are ready.
vi.mock("../lib/rateLimits", async () =>
	(await import("../test/mocks.helpers")).rateLimiterMock()
);
// A sent message stays held for its check.
vi.mock("./moderation/check", async (original) => ({
	...(await original<typeof import("./moderation/check")>()),
	startCheck: () => Promise.resolve(),
}));

type Chat = Awaited<ReturnType<typeof openChat>>;
type ItemsPage = FunctionReturnType<typeof api.chat.reads.items>;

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
		"typing.get": ({ t }, { conversationId }) =>
			t.query(api.chat.typing.get, { conversationId }),
	};

const modules = import.meta.glob<Record<string, unknown>>(
	["./*.ts", "!./*.test.ts"],
	{ eager: true }
);
const publicQueries = Object.entries(modules).flatMap(([file, module]) =>
	Object.entries(module)
		.filter(([, fn]) => {
			const { isPublic, isQuery } = fn as Record<string, unknown>;
			return isPublic && isQuery;
		})
		.map(([name]) => `${file.slice("./".length, -".ts".length)}.${name}`)
);

/** The rows a live query reads beside the messages. A change to one runs it again. */
const rowsBeside = ({ root }: Chat) =>
	root.run(async (ctx: MutationCtx) => ({
		conversations: await ctx.db.query("chat_conversations").collect(),
		members: await ctx.db.query("chat_members").collect(),
		states: await ctx.db.query("chat_states").collect(),
		typing: await ctx.db.query("chat_typing").collect(),
	}));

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

	it.each(["held", "blocked"])(
		"stays exactly the same as a message is sent and %s",
		async (outcome) => {
			const chat = await openChat();
			const { root, seeker, xolacer } = chat;
			for (const who of [seeker, xolacer, seeker, seeker]) {
				const itemId = await write(who, chat);
				await root.run((ctx) => releaseMessage(ctx, itemId, Date.now()));
			}
			// One of the other person's own is still held.
			await write(xolacer, chat);
			await seeker.t.mutation(api.chat.typing.set, {
				conversationId: chat.conversationId,
				typedAt: Date.now(),
			});

			const told = async () => {
				const answers: Record<string, unknown> = {
					rows: await rowsBeside(chat),
				};
				for (const [name, ask] of Object.entries(ASKED)) {
					answers[name] = await ask(xolacer, chat);
				}
				return answers;
			};
			const before = await told();
			expect(before["typing.get"]).not.toBeNull();

			vi.advanceTimersByTime(1000);
			const itemId = await write(seeker, chat);
			if (outcome === "blocked") {
				await root.run((ctx) => blockMessage(ctx, itemId, "threat"));
			}
			expect(await told()).toEqual(before);
		}
	);
});
