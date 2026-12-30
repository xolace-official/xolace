// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { deleteAccounts } from "../test/deletion.helpers";
import { becomeXolacer, openChat } from "../test/fixtures.helpers";
import { asAdmin, asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	pushNotificationsMock,
	rateLimiterMock,
} from "../test/mocks.helpers";
import { FAIL_OPEN_AFTER_MS } from "./moderation/ask";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
vi.mock("../lib/pushNotifications", (original) =>
	pushNotificationsMock(original)
);

type Chat = Awaited<ReturnType<typeof openChat>>;

const TABLES = [
	"chat_conversations",
	"chat_edits",
	"chat_items",
	"chat_members",
	"chat_reactions",
	"chat_receipts",
	"chat_removed_text",
	"chat_states",
	"chat_typing",
	"moderation_verdicts",
] as const;
/** More messages than one purge batch takes. */
const LONG_CHAT = 101;

const inboxOf = async (who: SeededUser) =>
	(await who.t.query(api.chat.reads.inbox, {})).map(
		(row) => row.conversationId
	);

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
	};
});

describe("deleting an account", () => {
	it.each<[string, (chat: Chat) => Promise<unknown>]>([
		[
			"takes its chats with it while Chat v1 is off, for both people",
			async ({ seeker }) => {
				vi.stubEnv("CHAT_V1_LIVE", "false");
				await deleteAccounts(seeker);
				vi.stubEnv("CHAT_V1_LIVE", "true");
			},
		],
		[
			"takes the chats with it once the other person's is deleted too",
			async ({ seeker, xolacer }) => {
				await deleteAccounts(seeker);
				await deleteAccounts(xolacer);
			},
		],
		[
			"does so the other way round",
			async ({ seeker, xolacer }) => {
				await deleteAccounts(xolacer);
				await deleteAccounts(seeker);
			},
		],
		[
			"does so where both go at once",
			({ seeker, xolacer }) => deleteAccounts(seeker, xolacer),
		],
	])("%s, and leaves others alone", async (_, erase) => {
		const chat = await openChat();
		const { conversationId, root, seeker, xolacer } = chat;
		const wren = await asNewUser(3, root);
		await becomeXolacer(wren);
		const other = await openChat({
			seeker: await asNewUser(4, root),
			xolacer: wren,
		});
		for (let n = 0; n < LONG_CHAT; n++) {
			await seeker.t.mutation(api.chat.messages.send, {
				clientId: `c${n}`,
				conversationId,
				text: `Message ${n}`,
			});
		}

		await wren.t.mutation(api.chat.messages.send, {
			clientId: "c",
			conversationId: other.conversationId,
			text: "Hi",
		});
		for (const [who, id] of [
			[seeker, conversationId],
			[xolacer, conversationId],
			[wren, other.conversationId],
		] as const) {
			await who.t.mutation(api.chat.typing.set, {
				conversationId: id,
				typedAt: Date.now(),
			});
		}
		// Every message's check, so each has its verdicts.
		await vi.advanceTimersByTimeAsync(1000);
		for (const [who, id] of [
			[xolacer, conversationId],
			[wren, other.conversationId],
		] as const) {
			const itemId = await root.run(async (ctx) => {
				const sent = await ctx.db
					.query("chat_items")
					.withIndex("by_conversation_and_seq", (q) =>
						q.eq("conversationId", id)
					)
					.order("desc")
					.first();
				if (!sent) {
					throw new Error("Nothing was sent");
				}
				await ctx.db.patch("chat_items", sent._id, {
					// Or reading it would tell nobody, and leave no receipt to erase.
					ordinal: 1,
					releasedAt: Date.now(),
					state: "released",
				});
				return sent._id;
			});
			const author = who === wren ? wren : seeker;
			// One edit is let through, so what it replaced is held, and one is still being checked.
			for (const text of ["Changed", "Changed again"]) {
				await author.t.mutation(api.chat.messages.edit, {
					conversationId: id,
					itemId,
					text,
				});
				// No model answers here, so it is let through as the time is up.
				await vi.advanceTimersByTimeAsync(
					text === "Changed" ? FAIL_OPEN_AFTER_MS : 0
				);
			}
			await who.t.mutation(api.chat.messages.react, {
				conversationId: id,
				emoji: "❤️",
				itemId,
			});
			await who.t.mutation(api.chat.reads.markRead, {
				conversationId: id,
				throughItemId: itemId,
			});
		}

		// Or a table could be left behind, and nothing here would tell.
		const empty = await root.run(async (ctx) => {
			const none: string[] = [];
			for (const table of TABLES) {
				const rows = await ctx.db.query(table).collect();
				const theirs = rows.some(
					(row) =>
						("conversationId" in row ? row.conversationId : row._id) ===
						conversationId
				);
				if (!theirs) {
					none.push(table);
				}
			}
			return none;
		});
		expect(empty).toEqual([]);

		await erase(chat);

		if (await root.run((ctx) => ctx.db.get("users", xolacer.userId))) {
			expect(await inboxOf(xolacer)).toEqual([]);
		}
		expect(await inboxOf(wren)).toEqual([other.conversationId]);
		const left = await root.run(
			async (ctx) =>
				await Promise.all(TABLES.map((table) => ctx.db.query(table).collect()))
		);
		const chatsLeft = left
			.flat()
			.map((row) => ("conversationId" in row ? row.conversationId : row._id));
		expect(new Set(chatsLeft)).toEqual(new Set([other.conversationId]));
		const rows = await root.run((ctx) =>
			ctx.db.query("xolacer_conversations").collect()
		);
		expect(rows.map(({ _id }) => _id)).toEqual([other.requestId]);
	});

	it.each([
		["the restrictions on it while Chat v1 is off", "false"],
		["marks those for the sweep while it is on", "true"],
	])(
		"takes the blocks either way and %s, and leaves others' alone",
		async (_, live) => {
			const { root, seeker, xolacer } = await openChat();
			const wren = await asNewUser(3, root);
			const pairs = [
				[seeker, xolacer],
				[xolacer, seeker],
				[xolacer, wren],
			] as const;
			await root.run(async (ctx) => {
				for (const [blocker, blocked] of pairs) {
					await ctx.db.insert("chat_blocks", {
						blockedProfileId: blocked.profileId,
						blockerProfileId: blocker.profileId,
						createdAt: 0,
					});
				}
				for (const { profileId } of [seeker, wren]) {
					await ctx.db.insert("moderation_restrictions", {
						by: "staff",
						createdAt: 0,
						kind: "ban",
						profileId,
					});
				}
			});

			vi.stubEnv("CHAT_V1_LIVE", live);
			await deleteAccounts(seeker);

			const left = await root.run(async (ctx) => ({
				banned: await ctx.db.query("moderation_restrictions").collect(),
				blocks: await ctx.db.query("chat_blocks").collect(),
			}));
			expect(left.blocks.map((row) => row.blockedProfileId)).toEqual([
				wren.profileId,
			]);
			expect(
				left.banned.map((row) => [row.profileId, row.accountDeletedAt])
			).toEqual([
				...(live === "true" ? [[seeker.profileId, expect.any(Number)]] : []),
				[wren.profileId, undefined],
			]);
		}
	);

	it.each([
		["an account", (who: SeededUser) => deleteAccounts(who)],
		[
			"one's data",
			async ({ profileId, root }: SeededUser) => {
				await root.mutation(internal.jobs.dataWipe.wipe, {
					emotionalProfileId: profileId,
				});
			},
		],
	])(
		"%s leaves an escalation from chat with neither the person nor the chat",
		async (_, erase) => {
			const { conversationId, root, seeker } = await openChat();
			const eventId = await root.mutation(internal.escalation.events.create, {
				actionTaken: "crisis_line_presented",
				chatConversationId: conversationId,
				emotionalProfileId: seeker.profileId,
				resourcesPresented: [],
				source: "chat",
				triggerConfidence: 0.9,
				triggerEvidence: "Chat check: crisis (0.90)",
				triggerType: "explicit_crisis_language",
			});
			await erase(seeker);
			const event = await root.run((ctx) =>
				ctx.db.get("escalation_events", eventId)
			);
			expect(event).toMatchObject({ source: "chat" });
			expect(event).not.toHaveProperty("chatConversationId");
			expect(event).not.toHaveProperty("emotionalProfileId");
		}
	);

	it("takes how far they read the announcements, and leaves those, and everyone else's", async () => {
		const leaver = await asNewUser(1);
		const stays = await asNewUser(2, leaver.root);
		const { root } = leaver;
		await asAdmin(9, root).mutation(api.admin.announcements.publish, {
			clientId: "a1",
			text: "The tent opens at six.",
		});
		for (const { t } of [leaver, stays]) {
			const [row] = await t.query(api.chat.reads.inbox, {});
			await t.mutation(api.chat.reads.markRead, {
				conversationId: row?.conversationId as Id<"chat_conversations">,
				throughItemId: row?.readThrough?.itemId as Id<"chat_items">,
			});
		}
		await deleteAccounts(leaver);
		const states = await root.run((ctx) =>
			ctx.db.query("chat_states").collect()
		);
		expect(states.map(({ profileId }) => profileId)).toEqual([stays.profileId]);
		expect(await inboxOf(stays)).toHaveLength(1);
	});
});
