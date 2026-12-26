// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { openChat } from "../test/fixtures.helpers";
import type { SeededUser } from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";
import { releaseMessage } from "./core/delivery";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
vi.mock("./moderation/check", async (original) => ({
	...(await original<typeof import("./moderation/check")>()),
	startCheck: () => Promise.resolve(),
}));

type Chat = Awaited<ReturnType<typeof openChat>>;

const TEXT = "Something I shouldn't have said";

/** A message of the seeker's that everyone has, then changed as #1309 or #1315 will. */
async function said({ conversationId, root, seeker }: Chat, change: object) {
	const { itemId } = await seeker.t.mutation(api.chat.messages.send, {
		clientId: "key",
		conversationId,
		text: TEXT,
	});
	await root.run(async (ctx) => {
		await releaseMessage(ctx, itemId, 0);
		await ctx.db.patch("chat_items", itemId, change);
	});
}

const rowOf = async (who: SeededUser) => {
	const [row] = await who.t.query(api.chat.reads.inbox, {});
	return row;
};

beforeEach(() => {
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => {
		vi.unstubAllEnvs();
	};
});

describe("a message that was taken back", () => {
	it.each([
		["deleted", { deletedAt: 1 }],
		// Xolace's comes first: its author can still delete it, and it stays removed by Xolace.
		["hidden", { deletedAt: 1, hidden: { at: 1 } }],
	])(
		"is %s to both, and nobody gets what it said",
		async (removed, change: Partial<Doc<"chat_items">>) => {
			const chat = await openChat();
			await said(chat, change);
			for (const who of [chat.seeker, chat.xolacer]) {
				const row = await rowOf(who);
				expect(row?.lastItem).toMatchObject({ parts: [], removed });
				const { page } = await who.t.query(api.chat.reads.items, {
					conversationId: chat.conversationId,
					paginationOpts: { cursor: null, numItems: 10 },
				});
				expect(JSON.stringify([row, page])).not.toContain(TEXT);
			}
		}
	);
});

describe("a muted chat", () => {
	it.each([[{}], [{ until: 5 }]])(
		"says so (%o) only in the list of who muted it",
		async (mute) => {
			const chat = await openChat();
			await chat.root.run(async (ctx) => {
				const states = await ctx.db.query("chat_states").collect();
				const mine = states.find(
					({ profileId }) => profileId === chat.seeker.profileId
				);
				await ctx.db.patch("chat_states", mine?._id as never, { mute });
			});
			expect((await rowOf(chat.seeker))?.mute).toEqual(mute);
			expect(await rowOf(chat.xolacer)).not.toHaveProperty("mute");
		}
	);
});
