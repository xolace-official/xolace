// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
	allScheduledCalls,
	expectCode,
	openChat,
	requestedPair,
	seedConversation,
} from "./fixtures.helpers";
import { asNewUser, type SeededUser } from "./harness.helpers";
import {
	aggregatesMock,
	chatCheckMock,
	posthogMock,
	rateLimiterMock,
	revenuecatMock,
} from "./mocks.helpers";

vi.mock("../chat/moderation/check", (original) =>
	chatCheckMock(original<typeof import("../chat/moderation/check")>)
);
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../presence", () => ({ presentProfileIds: async () => new Set() }));
vi.mock("../revenuecat", () => revenuecatMock());

/** What builds from before Chat v1 get (`docs/plan/chat-v1.md` §9.2). */

const NOW = Date.UTC(2026, 11, 10, 12);
const old = api.xolacerChat;
type Chat = Awaited<ReturnType<typeof requestedPair>>;
type Row = Partial<Doc<"xolacer_conversations">>;

/** The pairs' channels the server called Stream about. Signing up calls it too. */
let channels: string[] = [];
/** Every call to Stream. */
let sent = 0;

beforeEach(() => {
	sent = 0;
	channels = [];
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("STREAM_API_KEY", "key");
	vi.stubEnv("STREAM_API_SECRET", "secret");
	vi.stubEnv("STREAM_GONE", "");
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
	vi.stubGlobal("fetch", (url: string) => {
		sent += 1;
		const { pathname } = new URL(url);
		if (pathname.startsWith("/channels/messaging/")) {
			channels.push(pathname);
		}
		return Promise.resolve(new Response("{}"));
	});
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

const switchTo = (live: boolean) =>
	vi.stubEnv("CHAT_V1_LIVE", live ? "true" : "false");
const change = ({ requestId, root }: Chat, row: Row) =>
	root.run((ctx) => ctx.db.patch("xolacer_conversations", requestId, row));
const declare = (who: SeededUser) =>
	who.t.mutation(api.age.declarations.declare, {
		dateOfBirth: "1990-05-01",
		platform: "ios",
		promptVersion: "xolacer_chat.v1",
		surface: "xolacer_chat",
	});

/** All that is kept of a pair's chat, and what it has set going. */
const everythingOf = async ({ root }: Pick<Chat, "root">) => ({
	jobs: (await allScheduledCalls(root)).length,
	kept: await root.run(async (ctx) => ({
		conversations: await ctx.db.query("chat_conversations").collect(),
		items: await ctx.db.query("chat_items").collect(),
		members: await ctx.db.query("chat_members").collect(),
		rows: await ctx.db.query("xolacer_conversations").collect(),
	})),
});

/** What an old build can't do once chat has moved, each from where it could a moment before. */
const MOVED: [string, () => Promise<Chat>, (chat: Chat) => Promise<unknown>][] =
	[
		[
			"asking someone new",
			async () => {
				const chat = await requestedPair();
				await chat.root.run((ctx) =>
					ctx.db.delete("xolacer_conversations", chat.requestId)
				);
				await declare(chat.seeker);
				return chat;
			},
			({ seeker, xolacer }) =>
				seeker.t.mutation(old.requestConversation, {
					clientVersion: "1.19.0",
					xolacerProfileId: xolacer.profileId,
				}),
		],
		[
			"picking a chat back up",
			async () => {
				const chat = await openChat();
				await declare(chat.seeker);
				await chat.xolacer.t.mutation(old.restConversation, {
					conversationId: chat.requestId,
				});
				return chat;
			},
			({ requestId, seeker }) =>
				seeker.t.mutation(old.resumeConversation, {
					clientVersion: "1.19.0",
					conversationId: requestId,
				}),
		],
		[
			"accepting a request",
			requestedPair,
			({ requestId, xolacer }) =>
				xolacer.t.action(old.acceptRequest, { conversationId: requestId }),
		],
		[
			"an accept that was on its way as the switch flipped",
			requestedPair,
			({ requestId, root }) =>
				root.mutation(internal.xolacerChat.markAccepted, {
					conversationId: requestId,
					streamChannelId: "xolacer_1",
				}),
		],
	];

describe.each(MOVED)("%s", (what, before, tried) => {
	it("is refused once chat has moved, and changes nothing", async () => {
		const chat = await before();
		const was = await everythingOf(chat);
		await expect(tried(chat)).rejects.toMatchObject({
			data: { code: "chat_moved", message: "Update Xolace to keep chatting" },
		});
		expect(await everythingOf(chat)).toEqual(was);
		expect(channels).toEqual([]);
	});

	it("works with the switch off, also after it was on", async () => {
		const chat = await before();
		await expectCode(() => tried(chat), "chat_moved");
		switchTo(false);
		await tried(chat);
		const { rows } = (await everythingOf(chat)).kept;
		expect(rows.map(({ status }) => status)).toEqual([
			what === "asking someone new" ? "requested" : "open",
		]);
	});
});

describe("the lists", () => {
	const kindsFor = async ({ t }: SeededUser) =>
		(await t.query(old.myConversations, {})).map(({ kind }) => kind);

	it("hold nobody once chat has moved but announcements, and everyone with it back off", async () => {
		const { seeker, xolacer } = await openChat();
		expect(await seeker.t.query(old.directory, {})).toEqual([]);
		expect(await kindsFor(seeker)).toEqual(["broadcast"]);
		expect(await kindsFor(xolacer)).toEqual(["broadcast"]);
		// The new Connect goes on listing them.
		const { xolacers } = await seeker.t.query(
			api.xolacers.roster.directory,
			{}
		);
		const roster = xolacers.map(({ ask: _, ...card }) => card);
		expect(roster).toHaveLength(1);

		switchTo(false);
		expect(await seeker.t.query(old.directory, {})).toEqual(roster);
		expect(await kindsFor(seeker)).toEqual(["pair", "broadcast"]);
		expect(await kindsFor(xolacer)).toEqual(["pair", "broadcast"]);
	});

	it("keep the always-on Xolace channel row when the xolacer kill switch is off, dropping only pair rows (#377)", async () => {
		const user = await asNewUser();
		await seedConversation(user.root, user.profileId, "resting");
		switchTo(false);
		vi.stubEnv("XOLACER_CHAT_ENABLED", "false");

		const rows = await user.t.query(old.myConversations, {});

		expect(rows.map((row) => row.kind)).toEqual(["broadcast"]);
	});
});

describe("a chat taken from its Xolacer", () => {
	const CONTEXT = {
		appVersion: "1.19.0",
		platform: "ios",
		route: "chat",
		themeName: "dark",
	};
	/** Every old function that takes a chat, as this person calls it: what comes back, or why not. */
	const everyAnswer = async (
		{ t }: SeededUser,
		{ requestId }: Pick<Chat, "requestId">
	) => {
		const args = { conversationId: requestId };
		const calls = {
			accept: () => t.action(old.acceptRequest, args),
			archive: () => t.mutation(old.archiveConversation, args),
			block: () => t.action(old.blockConversation, args),
			decline: () => t.mutation(old.declineRequest, args),
			delete: () => t.mutation(old.deleteConversation, args),
			flag: () =>
				t.mutation(api.productFeedbackFlags.flagMessage, {
					...args,
					context: CONTEXT,
					messageId: "m1",
				}),
			get: () => t.query(old.getConversation, args),
			rate: () => t.mutation(old.rateConversation, { ...args, rating: 5 }),
			rest: () => t.mutation(old.restConversation, args),
			resume: () => t.mutation(old.resumeConversation, args),
			touch: () => t.mutation(old.touchConversation, args),
			unarchive: () => t.mutation(old.unarchiveConversation, args),
		};
		const answers: Record<string, unknown> = {};
		for (const [name, call] of Object.entries(calls)) {
			answers[name] = await call().catch(
				(error: Error & { data?: unknown }) => error.data ?? error.message
			);
		}
		return answers;
	};

	it.each([true, false])(
		"answers them as someone who was never in it, Chat v1 on: %s",
		async (live) => {
			const chat = await openChat();
			const stranger = await asNewUser(9, chat.root);
			await chat.seeker.t.action(old.blockConversation, {
				conversationId: chat.requestId,
			});
			switchTo(live);
			const { rows } = (await everythingOf(chat)).kept;

			const theirs = await everyAnswer(chat.xolacer, chat);
			expect(theirs).toEqual(await everyAnswer(stranger, chat));
			expect(theirs).toMatchObject({
				archive: "Conversation does not belong to this user",
				// A thread that is open then says it isn't here. A refusal would take the whole app down.
				get: null,
			});
			expect((await everythingOf(chat)).kept.rows).toEqual(rows);
		}
	);

	it.each([true, false])(
		"does so too where they were blocked before they had answered, Chat v1 on: %s",
		async (live) => {
			const chat = await requestedPair();
			const stranger = await asNewUser(9, chat.root);
			await chat.seeker.t.action(old.blockConversation, {
				conversationId: chat.requestId,
			});
			switchTo(live);
			expect(await everyAnswer(chat.xolacer, chat)).toEqual(
				await everyAnswer(stranger, chat)
			);
		}
	);

	it("leaves the seeker's as it was, but for who ended it", async () => {
		const chat = await openChat();
		await chat.seeker.t.action(old.blockConversation, {
			conversationId: chat.requestId,
		});
		expect(await everyAnswer(chat.seeker, chat)).toMatchObject({
			archive: null,
			get: { closedReason: "blocked", role: "user", status: "closed" },
		});
	});

	it("comes back to them to answer when they are asked in it again", async () => {
		const chat = await openChat();
		const args = { conversationId: chat.requestId };
		const listed = async () =>
			(await chat.xolacer.t.query(old.myConversations, {})).filter(
				({ kind }) => kind === "pair"
			).length;
		switchTo(false);
		await change(chat, { closedReason: "declined", status: "closed" });
		await chat.xolacer.t.mutation(old.deleteConversation, args);
		expect(await chat.xolacer.t.query(old.getConversation, args)).toBeNull();

		await declare(chat.seeker);
		await chat.seeker.t.mutation(old.requestConversation, {
			clientVersion: "1.19.0",
			xolacerProfileId: chat.xolacer.profileId,
		});
		expect(await listed()).toBe(1);
		expect(await chat.xolacer.t.query(old.getConversation, args)).toMatchObject(
			{ role: "xolacer", status: "requested" }
		);
		await chat.xolacer.t.mutation(old.declineRequest, args);
		// Theirs no more: nothing lists what wouldn't open.
		expect(await listed()).toBe(0);
		expect(await chat.xolacer.t.query(old.getConversation, args)).toBeNull();
	});
});

describe("someone who was blocked", () => {
	it.each([true, false])(
		"is told only that it closed, Chat v1 on: %s",
		async (live) => {
			const chat = await openChat();
			const args = { conversationId: chat.requestId };
			await chat.xolacer.t.action(old.blockConversation, args);
			switchTo(live);
			const told = await chat.seeker.t.query(old.getConversation, args);
			expect(told).toMatchObject({
				closedReason: "xolacer_left",
				status: "closed",
			});
			await expect(
				chat.seeker.t.mutation(old.rateConversation, { ...args, rating: 1 })
			).rejects.toThrow("Nothing to rate yet");
			// Who made it can know.
			expect(
				await chat.xolacer.t.query(old.getConversation, args)
			).toMatchObject({ closedReason: "blocked" });
		}
	);

	it("still gets their old chat, where the block hid it from both in Chat v1", async () => {
		const chat = await openChat();
		const args = { conversationId: chat.requestId };
		switchTo(false);
		await chat.xolacer.t.action(old.blockConversation, args);
		expect(await chat.seeker.t.query(old.getConversation, args)).toMatchObject({
			closedReason: "xolacer_left",
			role: "user",
		});
		expect(
			await chat.seeker.t.mutation(old.archiveConversation, args)
		).toBeNull();
	});

	it.each([
		["an open chat", openChat],
		["a request", requestedPair],
	] as const)(
		"leaves the Xolacer who blocked them with %s from before Chat v1 first went on",
		async (_, start) => {
			const chat = await start();
			switchTo(false);
			const args = { conversationId: chat.requestId };
			const block = () => chat.xolacer.t.action(old.blockConversation, args);
			await block();
			const before = await everythingOf(chat);

			// An answer that got lost has the app try again.
			expect(await block()).toBeNull();
			expect(await everythingOf(chat)).toEqual(before);
			for (const live of [false, true]) {
				switchTo(live);
				expect(
					await chat.xolacer.t.query(old.getConversation, args)
				).toMatchObject({
					closedReason: "blocked",
					role: "xolacer",
					status: "closed",
				});
				expect(
					(await chat.xolacer.t.query(old.myConversations, {})).filter(
						({ kind }) => kind === "pair"
					)
				).toEqual([]);
			}
		}
	);

	it("nor by a block from before anybody recorded whose it was", async () => {
		const chat = await requestedPair();
		await change(chat, { closedReason: "blocked", status: "closed" });
		for (const { t } of [chat.seeker, chat.xolacer]) {
			expect(
				await t.query(old.getConversation, { conversationId: chat.requestId })
			).toMatchObject({ closedReason: "xolacer_left" });
		}
	});
});

describe("once Stream is deleted", () => {
	const token = ({ t }: SeededUser) => t.action(old.getStreamToken, {});

	it("says that chat has moved to whoever asks for a token, which the flip alone doesn't", async () => {
		const user = await asNewUser();
		expect(await token(user)).toMatchObject({ userId: user.profileId });
		vi.stubEnv("STREAM_GONE", "true");
		await expectCode(() => token(user), "chat_moved");
		vi.stubEnv("STREAM_GONE", "false");
		expect(await token(user)).toMatchObject({ userId: user.profileId });
	});

	it("keeps the rest as it is, and calls Stream for nothing", async () => {
		vi.stubEnv("STREAM_GONE", "true");
		// Its keys may be gone too.
		vi.stubEnv("STREAM_API_KEY", undefined);
		vi.stubEnv("STREAM_API_SECRET", undefined);
		const logged = [
			vi.spyOn(console, "error").mockClear(),
			vi.spyOn(console, "warn").mockClear(),
		];
		const chat = await openChat();
		await change(chat, { streamChannelId: "xolacer_1" });
		const { root, seeker, xolacer } = chat;
		expect(await seeker.t.query(old.status, {})).toMatchObject({
			enabled: true,
		});
		expect(await seeker.t.query(old.myConversations, {})).toHaveLength(1);

		const { profileId } = seeker;
		await seeker.t.action(old.blockConversation, {
			conversationId: chat.requestId,
		});
		await root.action(internal.xolacerChat.freezeBlocked, {
			channelId: "xolacer_1",
			tries: 0,
		});
		await root.action(internal.xolacerChat.purgeStreamUser, { profileId });
		await root.action(internal.streamSetup.addToXolaceChannel, { profileId });
		await root.action(internal.productFeedbackFlags.flagSubjectOnStream, {
			reporterProfileId: profileId,
			subjectProfileId: xolacer.profileId,
		});
		expect(sent).toBe(0);
		for (const log of logged) {
			expect(log).not.toHaveBeenCalled();
		}
		// Nothing is tried again later either.
		const jobs = (await allScheduledCalls(root)).map(({ args, name }) => ({
			again: args.attempt ?? args.tries,
			name,
		}));
		expect(jobs.filter(({ again }) => Number(again) > 0)).toEqual([]);
	});
});
