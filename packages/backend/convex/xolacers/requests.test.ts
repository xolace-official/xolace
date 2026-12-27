// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { stopCounting } from "../chat/core/unread";
import {
	allScheduledCalls,
	becomeXolacer,
	expectCode,
	requestedPair,
} from "../test/fixtures.helpers";
import {
	asNewUser,
	makeIdentity,
	type SeededUser,
} from "../test/harness.helpers";
import {
	aggregatesMock,
	chatCheckMock,
	posthogMock,
	rateLimiterMock,
} from "../test/mocks.helpers";

vi.mock("../chat/moderation/check", (original) =>
	chatCheckMock(original<typeof import("../chat/moderation/check")>)
);
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
vi.mock("../posthog", () => posthogMock());

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const CAMPER = /^Camper [A-Z0-9]{4}$/;
const NOW = Date.UTC(2026, 11, 10, 12);
const { accept, decline, request, requests } = api.xolacers.requests;

type RequestId = Id<"xolacer_conversations">;
type Row = Doc<"xolacer_conversations">;
type Pair = Awaited<ReturnType<typeof requestedPair>>;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const declare = (who: SeededUser, dateOfBirth = "1990-05-01") =>
	who.t.mutation(api.age.declarations.declare, {
		dateOfBirth,
		platform: "ios",
		promptVersion: "xolacer_chat.v1",
		surface: "xolacer_chat",
	});

/** An adult and a Xolacer who have never talked. */
async function strangers() {
	const seeker = await asNewUser(1);
	const xolacer = await asNewUser(2, seeker.root);
	await declare(seeker);
	await becomeXolacer(xolacer);
	return { root: seeker.root, seeker, xolacer };
}

const ask = (seeker: SeededUser, { profileId }: SeededUser) =>
	seeker.t.mutation(request, { xolacerProfileId: profileId });
const rowOf = async ({ root }: SeededUser, requestId: RequestId) =>
	await root.run((ctx) => ctx.db.get("xolacer_conversations", requestId));
const change = (who: SeededUser, requestId: RequestId, row: Partial<Row>) =>
	who.root.run((ctx) => ctx.db.patch("xolacer_conversations", requestId, row));
const stopped = (
	{ profileId, root }: SeededUser,
	kind: Doc<"moderation_restrictions">["kind"] = "ban"
) =>
	root.run((ctx) =>
		ctx.db.insert("moderation_restrictions", {
			by: "staff",
			createdAt: 0,
			kind,
			profileId,
			...(kind === "restrict" ? { until: NOW + DAY } : {}),
		})
	);
/** A block on the pair's other row: the Xolacer once asked the seeker, who is one too. */
const blockedTheOtherWay = ({ root, seeker, xolacer }: Pair) =>
	root.run((ctx) =>
		ctx.db.insert("xolacer_conversations", {
			closedReason: "blocked",
			requestedAt: 0,
			status: "closed",
			userProfileId: xolacer.profileId,
			xolacerProfileId: seeker.profileId,
		})
	);
const incomingTo = async (xolacer: SeededUser) =>
	(await xolacer.t.query(requests, {})).incoming;
const inboxOf = (who: SeededUser) => who.t.query(api.chat.reads.inbox, {});

/** A chat's timeline, the first thing first, by what each thing is. */
async function timelineOf(
	who: SeededUser,
	conversationId: Id<"chat_conversations">
) {
	const { page } = await who.t.query(api.chat.reads.items, {
		conversationId,
		paginationOpts: { cursor: null, numItems: 50 },
	});
	return page.map((item) => item.card?.kind ?? item.event?.kind).reverse();
}

const pushesTo = async ({ profileId, root }: SeededUser) =>
	(await allScheduledCalls(root))
		.filter(
			({ args, name }) =>
				name.endsWith("chatNotifications:send") &&
				args.emotionalProfileId === profileId
		)
		.map(({ args }) => args.type);

/** `count` other seekers, each with a chat of this standing with this Xolacer. */
const seedWith = (
	{ profileId, root }: SeededUser,
	side: "userProfileId" | "xolacerProfileId",
	count: number,
	row: Partial<Row>
) =>
	root.run(async (ctx) => {
		const user = await ctx.db.query("users").first();
		if (!user) {
			throw new Error("No user");
		}
		const { _creationTime, _id, ...profile } =
			(await ctx.db.get("emotional_profiles", user.emotionalProfileId)) ?? {};
		for (let n = 0; n < count; n++) {
			const other = await ctx.db.insert(
				"emotional_profiles",
				profile as Doc<"emotional_profiles">
			);
			const { _creationTime: _made, _id: _user, ...account } = user;
			await ctx.db.insert("users", {
				...account,
				emotionalProfileId: other,
				tokenIdentifier: `seeded|${other}`,
			});
			await ctx.db.insert("xolacer_conversations", {
				requestedAt: Date.now(),
				status: "open",
				userProfileId: other,
				xolacerProfileId: other,
				...row,
				[side]: profileId,
			});
		}
	});

it("does nothing while Chat v1 is off", async () => {
	const { requestId, root, seeker, xolacer } = await requestedPair();
	vi.stubEnv("CHAT_V1_LIVE", "false");
	await expectCode(() => ask(seeker, xolacer), "not_live");
	await expectCode(() => incomingTo(xolacer), "not_live");
	for (const answer of [accept, decline]) {
		await expectCode(
			() => xolacer.t.mutation(answer, { requestId }),
			"not_live"
		);
	}
	expect(
		await root.run((ctx) => ctx.db.get("xolacer_conversations", requestId))
	).toMatchObject({ status: "requested" });
});

describe("asking for a chat", () => {
	it("reaches the Xolacer with who asks, from where, and when it lapses", async () => {
		const { seeker, xolacer } = await strangers();
		const requestId = await ask(seeker, xolacer);

		const [incoming] = await incomingTo(xolacer);
		expect(incoming).toEqual({
			name: expect.stringMatching(CAMPER),
			origin: "direct",
			requestExpiresAt: NOW + 48 * HOUR,
			requestedAt: NOW,
			requestId,
			talkedBefore: false,
		});
		expect(await seeker.t.query(requests, {})).toEqual({
			incoming: [],
			outgoing: [
				{
					name: "River",
					requestExpiresAt: NOW + 48 * HOUR,
					requestedAt: NOW,
					requestId,
					xolacerProfileId: xolacer.profileId,
				},
			],
		});
		expect(await pushesTo(xolacer)).toEqual(["chat_request"]);
	});

	it("shows the first to lapse first, also with more waiting than are shown", async () => {
		const { seeker, xolacer } = await strangers();
		await seedWith(xolacer, "xolacerProfileId", 100, {
			requestExpiresAt: NOW + 3 * DAY,
			status: "requested",
		});
		const requestId = await ask(seeker, xolacer);
		const incoming = await incomingTo(xolacer);
		expect(incoming).toHaveLength(100);
		expect(incoming[0].requestId).toBe(requestId);
	});

	it("is one request, asked twice at once, and one chat once open", async () => {
		const { root, seeker, xolacer } = await strangers();
		const [first, second] = await Promise.all([
			ask(seeker, xolacer),
			ask(seeker, xolacer),
		]);
		expect(second).toBe(first);
		await xolacer.t.mutation(accept, { requestId: first });
		// It has nothing left to lapse.
		expect(await rowOf(seeker, first)).not.toHaveProperty("requestExpiresAt");
		expect(await ask(seeker, xolacer)).toBe(first);
		expect(await incomingTo(xolacer)).toEqual([]);
		expect(await pushesTo(xolacer)).toEqual(["chat_request"]);
		const rows = await root.run((ctx) =>
			ctx.db.query("xolacer_conversations").collect()
		);
		expect(rows).toHaveLength(1);
	});

	it("needs an adult, who says so", async () => {
		const { seeker, xolacer } = await strangers();
		const unknown = await asNewUser(3, seeker.root);
		const teen = await asNewUser(4, seeker.root);
		await declare(teen, "2010-05-01");
		await expectCode(() => ask(unknown, xolacer), "age_required");
		await expectCode(() => ask(teen, xolacer), "age_restricted");
		expect(await incomingTo(xolacer)).toEqual([]);
	});

	it.each<[string, (pair: Pair) => Promise<unknown>]>([
		[
			"paused",
			({ xolacer }) =>
				xolacer.t.mutation(api.xolacers.myProfile.setActive, { active: false }),
		],
		[
			"is no longer a Xolacer",
			({ root, xolacer }) =>
				root.run((ctx) =>
					ctx.db.patch("users", xolacer.userId, { isXolacer: false })
				),
		],
		[
			"was suspended",
			({ root, xolacer }) =>
				root.run((ctx) =>
					ctx.db.patch("users", xolacer.userId, { accountStatus: "suspended" })
				),
		],
		["is banned from chat", ({ xolacer }) => stopped(xolacer)],
		[
			"has 8 chats open",
			({ xolacer }) => seedWith(xolacer, "xolacerProfileId", 8, {}),
		],
		[
			"blocked them",
			({ root, seeker, xolacer }) =>
				root.run((ctx) =>
					ctx.db.insert("chat_blocks", {
						blockedProfileId: seeker.profileId,
						blockerProfileId: xolacer.profileId,
						createdAt: 0,
					})
				),
		],
		[
			"they blocked",
			({ root, seeker, xolacer }) =>
				root.run((ctx) =>
					ctx.db.insert("chat_blocks", {
						blockedProfileId: xolacer.profileId,
						blockerProfileId: seeker.profileId,
						createdAt: 0,
					})
				),
		],
		[
			"blocked them on the old chat",
			({ requestId, seeker }) =>
				change(seeker, requestId, { closedReason: "blocked" }),
		],
		[
			"blocked them on the old chat, where it was the Xolacer who had asked",
			blockedTheOtherWay,
		],
	])(
		"says no more of a Xolacer who %s than that they take no chats",
		async (_, stop) => {
			const pair = await requestedPair();
			await declare(pair.seeker);
			await change(pair.seeker, pair.requestId, { status: "closed" });
			await stop(pair);
			await expectCode(() => ask(pair.seeker, pair.xolacer), "not_taking");
		}
	);

	it("refuses themself, one who left, and a person Xolace has stopped", async () => {
		const pair = await requestedPair();
		const { requestId, seeker, xolacer } = pair;
		await declare(seeker);
		await expectCode(() => ask(seeker, seeker), "own_profile");
		await change(seeker, requestId, {
			closedReason: "xolacer_left",
			status: "closed",
		});
		await expectCode(() => ask(seeker, xolacer), "xolacer_left");
		await change(seeker, requestId, { closedReason: "expired" });
		await stopped(seeker);
		await expectCode(() => ask(seeker, xolacer), "banned");
	});

	it("refuses a third request waiting, and a fourth chat open", async () => {
		const { seeker, xolacer } = await strangers();
		await seedWith(seeker, "userProfileId", 2, { status: "requested" });
		await expectCode(() => ask(seeker, xolacer), "pending_limit");
		vi.setSystemTime(NOW + 48 * HOUR);
		// Both have lapsed, whether or not the sweep has been.
		await ask(seeker, xolacer);

		const other = await asNewUser(3, seeker.root);
		await declare(other);
		await seedWith(other, "userProfileId", 3, { status: "open" });
		await expectCode(() => ask(other, xolacer), "seeker_limit");
	});

	it("waits a day after a decline, and not at all once a request lapsed", async () => {
		const { seeker, xolacer } = await strangers();
		const requestId = await ask(seeker, xolacer);
		await xolacer.t.mutation(decline, { requestId });
		await expect(ask(seeker, xolacer)).rejects.toMatchObject({
			data: { code: "decline_cooldown", until: NOW + DAY },
		});

		vi.setSystemTime(NOW + DAY);
		expect(await ask(seeker, xolacer)).toBe(requestId);
		vi.setSystemTime(NOW + DAY + 48 * HOUR);
		expect(await ask(seeker, xolacer)).toBe(requestId);
		expect(await incomingTo(xolacer)).toMatchObject([
			{ requestExpiresAt: NOW + DAY + 96 * HOUR },
		]);
	});
});

describe("accepting a request", () => {
	it("opens one conversation for both, the seeker's with the safety tips first", async () => {
		const { requestId, seeker, xolacer } = await requestedPair();
		expect(await inboxOf(seeker)).toEqual([]);

		const conversationId = await xolacer.t.mutation(accept, { requestId });

		const row = { conversationId, kind: "xolacer_chat", status: "open" };
		const accepted = { event: { kind: "accepted" }, type: "event" };
		expect(await inboxOf(seeker)).toMatchObject([
			{
				...row,
				counterpart: { nameShown: "River" },
				lastItem: { ...accepted, mine: false },
			},
		]);
		expect(await inboxOf(xolacer)).toMatchObject([
			{
				...row,
				counterpart: { nameShown: "Camper AB12" },
				lastItem: { ...accepted, mine: true },
			},
		]);
		expect(await timelineOf(seeker, conversationId)).toEqual([
			"safety_tips",
			"accepted",
		]);
		expect(await timelineOf(xolacer, conversationId)).toEqual(["accepted"]);
		expect(await pushesTo(seeker)).toEqual(["chat_accepted"]);
	});

	it("is only for the Xolacer who was asked", async () => {
		const { requestId, root, seeker, xolacer } = await requestedPair();
		const wren = await asNewUser(3, root);
		await becomeXolacer(wren);
		for (const other of [seeker, wren]) {
			await expectCode(
				() => other.t.mutation(accept, { requestId }),
				"chat_request_gone"
			);
			await expectCode(
				() => other.t.mutation(decline, { requestId }),
				"chat_request_gone"
			);
		}
		expect(await incomingTo(xolacer)).toHaveLength(1);
		expect(await inboxOf(wren)).toEqual([]);
	});

	it("is answered only as the person who tapped, whoever is signed in by then", async () => {
		const { requestId, seeker, xolacer } = await requestedPair();
		const as = (who: number) => ({
			clerkUserId: makeIdentity(who).subject,
			requestId,
		});
		for (const answer of [accept, decline]) {
			await expectCode(() => seeker.t.mutation(answer, as(2)), "wrong_account");
			await expectCode(
				() => xolacer.t.mutation(answer, as(1)),
				"wrong_account"
			);
		}
		expect(await xolacer.t.mutation(accept, as(2))).toBeTruthy();
	});

	it("accepted twice, is the same chat with one of everything", async () => {
		const { requestId, seeker, xolacer } = await requestedPair();
		const [first, second] = await Promise.all([
			xolacer.t.mutation(accept, { requestId }),
			xolacer.t.mutation(accept, { requestId }),
		]);
		expect(second).toBe(first);
		expect(await timelineOf(seeker, first)).toEqual([
			"safety_tips",
			"accepted",
		]);
		expect(await pushesTo(seeker)).toEqual(["chat_accepted"]);
	});

	it("ends in one answer when it was accepted on one phone and declined on another", async () => {
		const { requestId, seeker, xolacer } = await requestedPair();
		await xolacer.t.mutation(accept, { requestId });
		await expectCode(
			() => xolacer.t.mutation(decline, { requestId }),
			"chat_request_gone"
		);
		expect(await inboxOf(seeker)).toMatchObject([{ status: "open" }]);

		const wren = await asNewUser(3, seeker.root);
		await becomeXolacer(wren);
		await declare(seeker);
		const other = await ask(seeker, wren);
		await wren.t.mutation(decline, { requestId: other });
		await wren.t.mutation(decline, { requestId: other });
		await expectCode(
			() => wren.t.mutation(accept, { requestId: other }),
			"chat_request_gone"
		);
		expect(await pushesTo(seeker)).toEqual(["chat_accepted", "chat_declined"]);
	});

	it("is too late once it lapsed, swept or not, and neither has it waiting", async () => {
		const { requestId, seeker, xolacer } = await requestedPair();
		vi.setSystemTime(NOW + 48 * HOUR - 1);
		// A phone's clock may be hours off, either way: the server goes by its own.
		const waiting = { now: NOW + 5 * DAY };
		expect(await xolacer.t.query(requests, waiting)).toMatchObject({
			incoming: [{ requestId }],
		});
		expect(await seeker.t.query(requests, waiting)).toMatchObject({
			outgoing: [{ requestId }],
		});
		vi.setSystemTime(NOW + 48 * HOUR);
		for (const { t } of [seeker, xolacer]) {
			expect(await t.query(requests, { now: NOW })).toEqual({
				incoming: [],
				outgoing: [],
			});
		}
		for (const answer of [accept, decline]) {
			await expectCode(
				() => xolacer.t.mutation(answer, { requestId }),
				"chat_request_gone"
			);
		}
		expect(await inboxOf(seeker)).toEqual([]);
	});

	it.each<[string, (pair: Pair) => Promise<unknown>]>([
		[
			"one of the two blocked the other",
			({ root, seeker, xolacer }) =>
				root.run((ctx) =>
					ctx.db.insert("chat_blocks", {
						blockedProfileId: xolacer.profileId,
						blockerProfileId: seeker.profileId,
						createdAt: 0,
					})
				),
		],
		["one had blocked the other on the old chat", blockedTheOtherWay],
		["the seeker was banned from chat", ({ seeker }) => stopped(seeker)],
		[
			"the seeker was suspended",
			({ root, seeker }) =>
				root.run((ctx) =>
					ctx.db.patch("users", seeker.userId, { accountStatus: "suspended" })
				),
		],
		[
			"they are no longer a Xolacer",
			({ root, xolacer }) =>
				root.run((ctx) =>
					ctx.db.patch("users", xolacer.userId, { isXolacer: false })
				),
		],
	])(
		"is gone from the list, and can't be accepted, once %s",
		async (_, stop) => {
			const pair = await requestedPair();
			await stop(pair);
			expect(await incomingTo(pair.xolacer)).toEqual([]);
			await expectCode(
				() => pair.xolacer.t.mutation(accept, { requestId: pair.requestId }),
				"chat_request_gone"
			);
		}
	);

	it.each([
		["the Xolacer has 8 chats open", "xolacer", 8, "xolacer_full"],
		["the seeker has 3 chats open", "seeker", 3, "seeker_limit"],
	] as const)("waits, while %s", async (_, who, count, code) => {
		const pair = await requestedPair();
		await seedWith(
			pair[who],
			who === "xolacer" ? "xolacerProfileId" : "userProfileId",
			count,
			{}
		);
		await expectCode(
			() => pair.xolacer.t.mutation(accept, { requestId: pair.requestId }),
			code
		);
		expect(await incomingTo(pair.xolacer)).toHaveLength(1);
	});

	it.each([
		["banned", "ban"],
		["restricted", "restrict"],
	] as const)("isn't for a Xolacer who is %s", async (code, kind) => {
		const { requestId, seeker, xolacer } = await requestedPair();
		await stopped(xolacer, kind);
		await expectCode(() => xolacer.t.mutation(accept, { requestId }), code);
		expect(await rowOf(seeker, requestId)).toMatchObject({
			status: "requested",
		});
		expect(await inboxOf(seeker)).toEqual([]);
	});

	it("is only for an adult: a minor is refused and nothing opens", async () => {
		const { requestId, root, seeker, xolacer } = await requestedPair();
		await declare(xolacer, "2012-05-01");
		await expectCode(
			() => xolacer.t.mutation(accept, { requestId }),
			"age_restricted"
		);
		expect(await inboxOf(seeker)).toEqual([]);
		const after = await root.run(async (ctx) => ({
			conversations: await ctx.db.query("chat_conversations").collect(),
			request: await ctx.db.get("xolacer_conversations", requestId),
		}));
		expect(after).toMatchObject({
			conversations: [],
			request: { status: "requested" },
		});
	});
});

describe("asking again in a chat that rested", () => {
	async function accepted() {
		const { seeker, xolacer } = await strangers();
		const requestId = await ask(seeker, xolacer);
		const conversationId = await xolacer.t.mutation(accept, { requestId });
		return { conversationId, requestId, seeker, xolacer };
	}
	async function rested() {
		const chat = await accepted();
		const { conversationId, requestId, seeker, xolacer } = chat;
		await seeker.root.run((ctx) =>
			ctx.db.patch("chat_conversations", conversationId, { status: "resting" })
		);
		await change(seeker, requestId, {
			restingReason: "quiet",
			status: "resting",
		});
		for (const { t } of [seeker, xolacer]) {
			await t.mutation(api.chat.states.archive, { conversationId });
			await t.mutation(api.chat.states.mute, {
				conversationId,
				duration: "always",
			});
		}
		vi.setSystemTime(NOW + DAY);
		return chat;
	}
	async function askedAgain() {
		const chat = await rested();
		expect(await ask(chat.seeker, chat.xolacer)).toBe(chat.requestId);
		return chat;
	}

	it.each([
		["2 requests waiting", 2, "requested", "pending_limit"],
		["3 chats open", 3, "open", "seeker_limit"],
	] as const)("is refused with %s", async (_, count, status, code) => {
		const { requestId, seeker, xolacer } = await rested();
		await seedWith(seeker, "userProfileId", count, { status });
		await expectCode(() => ask(seeker, xolacer), code);
		expect(await rowOf(seeker, requestId)).toMatchObject({ status: "resting" });
	});

	it("opens one that had ended: both can write, and what was left unread counts again", async () => {
		const { conversationId, requestId, seeker, xolacer } = await accepted();
		const say = ({ t }: SeededUser, clientId: string) =>
			t.mutation(api.chat.messages.send, {
				clientId,
				conversationId,
				text: "Hi",
			});
		await say(xolacer, "before");
		// As ending one will (#1311).
		await seeker.root.run(async (ctx) => {
			await ctx.db.patch("chat_conversations", conversationId, {
				closedAt: NOW,
				status: "closed",
			});
			for (const { _id } of await ctx.db.query("chat_members").collect()) {
				await ctx.db.patch("chat_members", _id, { access: "none" });
			}
			await stopCounting(ctx, conversationId);
		});
		await change(seeker, requestId, { status: "closed" });

		await ask(seeker, xolacer);
		await xolacer.t.mutation(accept, { requestId });

		expect(await inboxOf(seeker)).toMatchObject([
			{ status: "open", unread: 1 },
		]);
		expect(
			await seeker.root.run((ctx) =>
				ctx.db.get("chat_conversations", conversationId)
			)
		).not.toHaveProperty("closedAt");
		await say(seeker, "after");
		await say(xolacer, "after too");
	});

	it("shows in Requests though they archived it, and accepting reopens the same chat for both", async () => {
		const { conversationId, requestId, seeker, xolacer } = await askedAgain();
		expect(await incomingTo(xolacer)).toMatchObject([
			{ requestId, talkedBefore: true },
		]);
		expect(await inboxOf(xolacer)).toEqual([]);

		expect(await xolacer.t.mutation(accept, { requestId })).toBe(
			conversationId
		);

		for (const who of [seeker, xolacer]) {
			expect(await inboxOf(who)).toMatchObject([
				{
					conversationId,
					lastItem: { event: { kind: "asked_again" }, mine: who === seeker },
					lastItemAt: NOW + DAY,
					mute: {},
					status: "open",
					unread: 0,
				},
			]);
		}
		for (const who of [seeker, xolacer]) {
			await who.t.mutation(api.chat.messages.send, {
				clientId: "c1",
				conversationId,
				text: "Hi again",
			});
		}
		// The tips are further up already: they had them the first time.
		expect(await timelineOf(xolacer, conversationId)).toEqual([
			"accepted",
			"asked_again",
			// What each has just said.
			undefined,
			undefined,
		]);
		expect((await timelineOf(seeker, conversationId)).slice(0, 3)).toEqual([
			"safety_tips",
			"accepted",
			"asked_again",
		]);
	});

	it("stays the pair's one chat though both delete the ask from an old build's list", async () => {
		const { conversationId, requestId, seeker, xolacer } = await askedAgain();
		await xolacer.t.mutation(decline, { requestId });
		for (const { t } of [seeker, xolacer]) {
			await t.mutation(api.xolacerChat.deleteConversation, {
				conversationId: requestId,
			});
		}
		vi.setSystemTime(NOW + 3 * DAY);
		expect(await ask(seeker, xolacer)).toBe(requestId);
		expect(await xolacer.t.mutation(accept, { requestId })).toBe(
			conversationId
		);
	});

	it("leaves the chat resting where it was when it is declined", async () => {
		const { conversationId, requestId, seeker, xolacer } = await askedAgain();
		await xolacer.t.mutation(decline, { requestId });
		const { page } = await seeker.t.query(api.chat.reads.archived, {
			paginationOpts: { cursor: null, numItems: 10 },
		});
		expect(page).toMatchObject([{ conversationId, status: "resting" }]);
	});

	it("gives the tips ahead of it to a seeker who never had them", async () => {
		const { conversationId, requestId, seeker, xolacer } = await askedAgain();
		await seeker.root.run(async (ctx) => {
			for (const item of await ctx.db.query("chat_items").collect()) {
				if (item.card) {
					await ctx.db.delete("chat_items", item._id);
				}
			}
		});
		await xolacer.t.mutation(accept, { requestId });
		expect(await timelineOf(seeker, conversationId)).toEqual([
			"accepted",
			"safety_tips",
			"asked_again",
		]);
	});
});

describe("requests nobody answered", () => {
	const sweep = ({ root }: SeededUser) =>
		root.mutation(internal.xolacers.expiry.sweep, {});
	const countWaiting = (root: SeededUser["root"]) =>
		root.run(
			async (ctx) =>
				(
					await ctx.db
						.query("xolacer_conversations")
						.withIndex("by_status_and_requestExpiresAt", (q) =>
							q.eq("status", "requested")
						)
						.collect()
				).length
		);

	it("lapse after 48 hours, and the seeker is told", async () => {
		const { seeker, xolacer } = await strangers();
		const requestId = await ask(seeker, xolacer);
		vi.setSystemTime(NOW + 48 * HOUR - 1);
		await sweep(seeker);
		expect(await rowOf(seeker, requestId)).toMatchObject({
			status: "requested",
		});
		vi.setSystemTime(NOW + 48 * HOUR);
		await sweep(seeker);
		expect(await rowOf(seeker, requestId)).toMatchObject({
			closedReason: "expired",
			status: "closed",
		});
		expect(await seeker.t.query(requests, {})).toEqual({
			incoming: [],
			outgoing: [],
		});
		expect(await pushesTo(seeker)).toEqual(["chat_expired"]);
	});

	it.each([
		[
			"with when they lapse",
			(at: number) => ({ requestExpiresAt: at + 48 * HOUR }),
		],
		["from builds that never wrote it", () => ({})],
	])("lapse behind any number still waiting: %s", async (_, stamped) => {
		const { root, seeker, xolacer } = await strangers();
		const young = NOW - HOUR;
		await seedWith(xolacer, "xolacerProfileId", 120, {
			requestedAt: young,
			status: "requested",
			...stamped(young),
		});
		const old = NOW - 50 * HOUR;
		await seedWith(seeker, "userProfileId", 130, {
			requestedAt: old,
			status: "requested",
			...stamped(old),
		});
		// One run; the rest it asks for itself.
		await sweep(seeker);
		await vi.waitFor(async () => expect(await countWaiting(root)).toBe(120));
	});
});
