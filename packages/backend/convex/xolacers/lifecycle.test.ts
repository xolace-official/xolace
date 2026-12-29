// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { blockMessage } from "../chat/core/delivery";
import { addEvent, givePrivateCard, writeMessage } from "../chat/core/timeline";
import {
	allScheduledCalls,
	becomeXolacer,
	blockOnStream,
	expectCode,
	openChat,
} from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	chatCheckMock,
	posthogMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";

const h = vi.hoisted(() => ({ plus: false }));
vi.mock("../chat/moderation/check", (original) =>
	chatCheckMock(original<typeof import("../chat/moderation/check")>)
);
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(() => h.plus));

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 10, 12);
const THEY_ARE_FULL = /^They have as many/;
const { end, pickBackUp, rest } = api.xolacers.lifecycle;
const { accept, decline, requestNow, requests } = api.xolacers.requests;

type Chat = Awaited<ReturnType<typeof openChat>>;
type Row = Doc<"xolacer_conversations">;
type Side = "seeker" | "xolacer";
const SIDES = ["seeker", "xolacer"] as const;

beforeEach(() => {
	h.plus = false;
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

/** An open chat between two adults. */
async function opened() {
	const chat = await openChat();
	await declare(chat.seeker);
	return chat;
}
const act = (
	{ t }: SeededUser,
	what: typeof rest | typeof pickBackUp | typeof end,
	{ conversationId }: Chat
) => t.mutation(what, { conversationId });

async function rested() {
	const chat = await opened();
	await act(chat.xolacer, rest, chat);
	return chat;
}
/** The seeker asked again while it rested. */
async function askedAgain() {
	const chat = await rested();
	await ask(chat);
	return chat;
}
const ask = ({ seeker, xolacer }: Chat) =>
	seeker.t.action(requestNow, { xolacerProfileId: xolacer.profileId });

const change = ({ requestId, root }: Chat, row: Partial<Row>) =>
	root.run((ctx) => ctx.db.patch("xolacer_conversations", requestId, row));

/** Where the kind's row and the core stand. They never say different things. */
const standing = ({ conversationId, requestId, root }: Chat) =>
	root.run(async (ctx) => {
		const row = await ctx.db.get("xolacer_conversations", requestId);
		const core = await ctx.db.get("chat_conversations", conversationId);
		return {
			closedReason: row?.closedReason,
			core: core?.status,
			expires: row?.requestExpiresAt,
			reason: row?.restingReason,
			row: row?.status,
		};
	});

/** Rested by a sweep. */
const QUIET = { core: "resting", reason: "quiet", row: "resting" };

const say = ({ t }: SeededUser, { conversationId }: Chat, text = "Hi") =>
	t.mutation(api.chat.messages.send, {
		clientId: `${text}-${Date.now()}`,
		conversationId,
		text,
	});

async function eventsFor({ t }: SeededUser, { conversationId }: Chat) {
	const { page } = await t.query(api.chat.reads.items, {
		conversationId,
		paginationOpts: { cursor: null, numItems: 50 },
	});
	return page
		.flatMap(({ event, mine }) => (event ? [{ ...event, mine }] : []))
		.reverse();
}
const kindsFor = async (who: SeededUser, chat: Chat) =>
	(await eventsFor(who, chat)).map(({ kind }) => kind);

const composerFor = async ({ t }: SeededUser, { conversationId }: Chat) =>
	(await t.query(api.chat.reads.thread, { conversationId }))?.composer;

const rowFor = async ({ t }: SeededUser, { conversationId }: Chat) =>
	(await t.query(api.chat.reads.inbox, {})).find(
		(row) => row.conversationId === conversationId
	);

const waitingFor = async ({ seeker, xolacer }: Chat) => [
	...(await xolacer.t.query(requests, {})).incoming,
	...(await seeker.t.query(requests, {})).outgoing,
];

const sanction = (
	{ profileId, root }: SeededUser,
	kind: Doc<"moderation_restrictions">["kind"]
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

/** This many more chats open for one of them, each with someone else. */
async function openMore(
	{ root }: Chat,
	{ profileId }: SeededUser,
	side: "userProfileId" | "xolacerProfileId",
	count: number
) {
	const other = await asNewUser(90 + count, root);
	await root.run(async (ctx) => {
		for (let n = 0; n < count; n++) {
			await ctx.db.insert("xolacer_conversations", {
				requestedAt: 0,
				status: "open",
				userProfileId: other.profileId,
				xolacerProfileId: other.profileId,
				[side]: profileId,
			});
		}
	});
}

const pushesIn = async ({ root }: Chat) =>
	(await allScheduledCalls(root))
		.filter(({ name }) => name.endsWith("chatNotifications:send"))
		.map(({ args }) => args.type);

describe("resting a chat", () => {
	it("stops both from writing, in the row and the core together, and says who did it", async () => {
		const chat = await opened();
		expect(await act(chat.xolacer, rest, chat)).toBeNull();

		expect(await standing(chat)).toEqual({
			core: "resting",
			reason: "manual",
			row: "resting",
		});
		for (const side of SIDES) {
			expect(await composerFor(chat[side], chat)).toMatchObject({
				state: "resting",
			});
			await expectCode(() => say(chat[side], chat), "resting");
			expect((await eventsFor(chat[side], chat)).at(-1)).toEqual({
				kind: "rested",
				mine: side === "xolacer",
			});
		}
	});
});

it("does nothing while Chat v1 is off", async () => {
	const chat = await opened();
	vi.stubEnv("CHAT_V1_LIVE", "false");
	for (const what of [rest, pickBackUp, end]) {
		await expectCode(() => act(chat.xolacer, what, chat), "not_live");
	}
	expect(await standing(chat)).toMatchObject({ core: "open", row: "open" });
});

describe("only the Xolacer", () => {
	it.each([
		["rests", rest],
		["ends", end],
	])("%s a chat", async (_, what) => {
		const chat = await opened();
		await expectCode(() => act(chat.seeker, what, chat), "only_xolacer");
		const stranger = await asNewUser(3, chat.root);
		await expectCode(() => act(stranger, what, chat), "chat_not_found");
		expect(await standing(chat)).toMatchObject({ core: "open", row: "open" });
	});

	it("does any of it to a Xolacer chat alone", async () => {
		const chat = await opened();
		await chat.root.run((ctx) =>
			ctx.db.delete("xolacer_conversations", chat.requestId)
		);
		for (const what of [rest, pickBackUp, end]) {
			await expectCode(() => act(chat.xolacer, what, chat), "chat_not_found");
		}
	});

	it.each<[string, (chat: Chat) => Promise<unknown>]>([
		["paused", ({ root, xolacer }) => pause(root, xolacer)],
		["restricted", ({ xolacer }) => sanction(xolacer, "restrict")],
		["no longer a Xolacer", (chat) => demote(chat)],
	])("can still do both once %s", async (_, stop) => {
		const chat = await opened();
		await stop(chat);
		await act(chat.xolacer, rest, chat);
		await act(chat.xolacer, end, chat);
		expect(await standing(chat)).toMatchObject({
			core: "closed",
			row: "closed",
		});
	});
});

const pause = (root: Chat["root"], { profileId }: SeededUser) =>
	root.run(async (ctx) => {
		const profile = await ctx.db
			.query("xolacer_profiles")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
			.unique();
		if (profile) {
			await ctx.db.patch("xolacer_profiles", profile._id, { active: false });
		}
	});
const demote = ({ root, xolacer }: Chat) =>
	root.run((ctx) =>
		ctx.db.patch("users", xolacer.userId, { isXolacer: false })
	);
const suspend = ({ root }: Chat, { userId }: SeededUser) =>
	root.run((ctx) =>
		ctx.db.patch("users", userId, { accountStatus: "suspended" })
	);
describe("picking a chat back up", () => {
	it.each(SIDES)(
		"lets both write again, when the %s does it, and leaves their lists alone",
		async (side) => {
			const chat = await rested();
			for (const { t } of [chat.seeker, chat.xolacer]) {
				await t.mutation(api.chat.states.archive, {
					conversationId: chat.conversationId,
				});
			}
			expect(await act(chat[side], pickBackUp, chat)).toBeNull();

			expect(await standing(chat)).toEqual({ core: "open", row: "open" });
			for (const who of SIDES) {
				expect((await eventsFor(chat[who], chat)).at(-1)).toEqual({
					kind: "picked_back_up",
					mine: who === side,
				});
				// Archived is each one's own, and no event takes it back.
				expect(await rowFor(chat[who], chat)).toBeUndefined();
			}
			await say(chat.seeker, chat, "from the seeker");
			await say(chat.xolacer, chat, "from the Xolacer");
			expect(await pushesIn(chat)).toEqual(["chat_accepted"]);
		}
	);

	it("does nothing in one that is open, at the limit too", async () => {
		const chat = await opened();
		await openMore(chat, chat.seeker, "userProfileId", 2);
		await openMore(chat, chat.xolacer, "xolacerProfileId", 8);
		expect(await act(chat.seeker, pickBackUp, chat)).toBeNull();
		expect(await standing(chat)).toEqual({ core: "open", row: "open" });
	});

	it("is once, however often and by whom it is tapped, and so is resting", async () => {
		const chat = await rested();
		await act(chat.xolacer, rest, chat);
		await Promise.all([
			act(chat.seeker, pickBackUp, chat),
			act(chat.xolacer, pickBackUp, chat),
			act(chat.seeker, pickBackUp, chat),
		]);
		expect(await kindsFor(chat.seeker, chat)).toEqual([
			"accepted",
			"rested",
			"picked_back_up",
		]);
	});

	it.each([
		[
			"seeker",
			"userProfileId",
			3,
			"seeker",
			"seeker_limit",
			{ hasPlus: false },
		],
		["seeker", "xolacerProfileId", 8, "xolacer", "xolacer_full", {}],
		["xolacer", "xolacerProfileId", 8, "xolacer", "xolacer_full", {}],
		["xolacer", "userProfileId", 3, "seeker", "seeker_limit", {}],
	] as const)(
		"by the %s is refused with as many open as can be: %s, %i",
		async (caller, column, max, whose, code, more) => {
			const chat = await rested();
			await openMore(chat, chat[whose], column, max - 1);
			await act(chat[caller], pickBackUp, chat);
			await act(chat.xolacer, rest, chat);
			await openMore(chat, chat[whose], column, 1);

			const said =
				caller === whose
					? new RegExp(`^You have ${max} chats open`)
					: THEY_ARE_FULL;
			await expect(act(chat[caller], pickBackUp, chat)).rejects.toMatchObject({
				data: { code, message: expect.stringMatching(said) },
			});
			const refused = await act(chat[caller], pickBackUp, chat).catch(
				({ data }) => data
			);
			const { code: _, message: __, ...rest_ } = refused;
			expect(rest_).toEqual(more);
			expect(await standing(chat)).toMatchObject({
				core: "resting",
				row: "resting",
			});
		}
	);

	it.each([
		["seeker", "seeker_limit"],
		["xolacer", "xolacer_full"],
	] as const)(
		"with both at their limit, tells the %s of their own",
		async (caller, code) => {
			const chat = await rested();
			await openMore(chat, chat.seeker, "userProfileId", 3);
			await openMore(chat, chat.xolacer, "xolacerProfileId", 8);
			await expectCode(() => act(chat[caller], pickBackUp, chat), code);
		}
	);

	it("says of a restricted Xolacer what it says of a full one, each time", async () => {
		const says = async (
			stop: (chat: Chat) => Promise<unknown>,
			more: (chat: Chat) => Promise<unknown>
		) => {
			const chat = await rested();
			await stop(chat);
			await more(chat);
			const refused = await act(chat.seeker, pickBackUp, chat).catch(
				({ data }) => data
			);
			expect(await standing(chat)).toMatchObject({ core: "resting" });
			return refused;
		};
		const restricted = (c: Chat) => sanction(c.xolacer, "restrict");
		const full = (c: Chat) => openMore(c, c.xolacer, "xolacerProfileId", 8);
		for (const [more, code] of [
			[async () => undefined, "xolacer_full"],
			[(c: Chat) => openMore(c, c.seeker, "userProfileId", 3), "seeker_limit"],
			[(c: Chat) => pause(c.root, c.xolacer), "not_taking"],
		] as const) {
			const said = await says(restricted, more);
			expect(said).toMatchObject({ code });
			expect(said).toEqual(await says(full, more));
		}
	});

	it("says nothing to a Xolacer of a restricted seeker", async () => {
		const chat = await rested();
		await sanction(chat.seeker, "restrict");
		await act(chat.xolacer, pickBackUp, chat);
		expect(await standing(chat)).toEqual({ core: "open", row: "open" });
	});

	it("tells a seeker at their own limit whether they have Plus", async () => {
		h.plus = true;
		const chat = await rested();
		await openMore(chat, chat.seeker, "userProfileId", 3);
		await expect(act(chat.seeker, pickBackUp, chat)).rejects.toMatchObject({
			data: { code: "seeker_limit", hasPlus: true },
		});
	});

	it.each<[string, Side, (chat: Chat) => Promise<unknown>, string]>([
		[
			"the Xolacer is paused",
			"seeker",
			(c) => pause(c.root, c.xolacer),
			"not_taking",
		],
		["they are no longer a Xolacer", "seeker", demote, "not_taking"],
		[
			"the Xolacer was banned",
			"seeker",
			(c) => sanction(c.xolacer, "ban"),
			"not_taking",
		],
		[
			"the Xolacer was suspended",
			"seeker",
			(c) => suspend(c, c.xolacer),
			"not_taking",
		],
		[
			"one had blocked the other on the old chat",
			"seeker",
			blockOnStream,
			"ended",
		],
		[
			"the seeker is restricted",
			"seeker",
			(c) => sanction(c.seeker, "restrict"),
			"restricted",
		],
		[
			"the seeker is banned",
			"seeker",
			(c) => sanction(c.seeker, "ban"),
			"banned",
		],
		["the seeker is a minor", "seeker", (c) => bornIn2012(c), "age_restricted"],
		[
			"the seeker's age isn't known",
			"seeker",
			(c) => forgetAge(c),
			"age_required",
		],
		[
			"the seeker was banned",
			"xolacer",
			(c) => sanction(c.seeker, "ban"),
			"not_taking",
		],
		[
			"the seeker was suspended",
			"xolacer",
			(c) => suspend(c, c.seeker),
			"not_taking",
		],
		["one had blocked the other", "xolacer", blockOnStream, "ended"],
		["they are no longer a Xolacer", "xolacer", demote, "not_taking"],
		[
			"the Xolacer is restricted",
			"xolacer",
			(c) => sanction(c.xolacer, "restrict"),
			"restricted",
		],
		["Xolace locked it", "xolacer", (c) => lock(c), "locked"],
	])("is refused once %s, to the %s", async (_, caller, stop, code) => {
		const chat = await rested();
		await stop(chat);
		await expectCode(() => act(chat[caller], pickBackUp, chat), code);
		expect(await standing(chat)).toMatchObject({
			core: "resting",
			row: "resting",
		});
	});

	it("leaves nothing of a request that got no yes before it could rest again", async () => {
		const chat = await rested();
		await change(chat, { closedReason: "expired", status: "closed" });
		await act(chat.seeker, pickBackUp, chat);
		expect(await standing(chat)).toEqual({ core: "open", row: "open" });
	});

	it("is a paused Xolacer's own to do", async () => {
		const chat = await rested();
		await pause(chat.root, chat.xolacer);
		await act(chat.xolacer, pickBackUp, chat);
		expect(await standing(chat)).toEqual({ core: "open", row: "open" });
	});
});

const bornIn2012 = ({ root }: Chat) =>
	root.run(async (ctx) => {
		for (const { _id } of await ctx.db.query("age_declarations").collect()) {
			await ctx.db.patch("age_declarations", _id, {
				dateOfBirth: "2012-05-01",
			});
		}
	});
const forgetAge = ({ root }: Chat) =>
	root.run(async (ctx) => {
		for (const { _id } of await ctx.db.query("age_declarations").collect()) {
			await ctx.db.delete("age_declarations", _id);
		}
	});
const lock = ({ conversationId, root }: Chat) =>
	root.run((ctx) =>
		ctx.db.patch("chat_conversations", conversationId, {
			lock: { at: NOW },
		})
	);

describe("ending a chat", () => {
	it.each([
		["an open", opened],
		["a resting", rested],
	])(
		"is for good, from %s one, and both can still read it",
		async (_, start) => {
			const chat = await start();
			expect(await act(chat.xolacer, end, chat)).toBeNull();
			await act(chat.xolacer, end, chat);

			expect(await standing(chat)).toEqual({
				closedReason: "xolacer_left",
				core: "closed",
				row: "closed",
			});
			for (const side of SIDES) {
				expect(await composerFor(chat[side], chat)).toEqual({
					state: "ended",
					text: "This chat has ended.",
				});
				const events = await eventsFor(chat[side], chat);
				expect(events.at(-1)).toEqual({
					kind: "ended",
					mine: side === "xolacer",
				});
				expect(events.filter(({ kind }) => kind === "ended")).toHaveLength(1);
				await expectCode(() => act(chat[side], pickBackUp, chat), "ended");
			}
			await expectCode(() => act(chat.xolacer, rest, chat), "ended");
			vi.setSystemTime(NOW + 30 * DAY);
			await expectCode(() => ask(chat), "xolacer_left");
			// Accepting told the seeker; nothing since has pushed.
			expect(await pushesIn(chat)).toEqual(["chat_accepted"]);
		}
	);

	it("frees the place it took on both sides", async () => {
		const chat = await opened();
		await openMore(chat, chat.seeker, "userProfileId", 2);
		const other = await asNewUser(3, chat.root);
		await becomeXolacer(other);
		const askOther = () =>
			chat.seeker.t.action(requestNow, { xolacerProfileId: other.profileId });
		await expectCode(askOther, "seeker_limit");
		await act(chat.xolacer, end, chat);
		await askOther();
	});

	it("keeps a block made on the old chat a block", async () => {
		const chat = await opened();
		await change(chat, { closedReason: "blocked", status: "closed" });
		await expectCode(() => act(chat.xolacer, rest, chat), "ended");
		await act(chat.xolacer, end, chat);
		expect(await standing(chat)).toMatchObject({
			closedReason: "blocked",
			core: "closed",
		});
	});
});

describe("asking again in a chat that rests", () => {
	const lapse = async ({ root }: Chat) => {
		vi.setSystemTime(NOW + 2 * DAY);
		await root.mutation(internal.xolacers.expiry.sweep, {});
	};
	const sayNo = ({ requestId, xolacer }: Chat) =>
		xolacer.t.mutation(decline, { requestId });

	it.each([
		["the Xolacer declines", sayNo, "chat_declined"],
		["nobody answers", lapse, "chat_expired"],
	])("leaves it resting, in the row too, when %s", async (_, answer, push) => {
		const chat = await askedAgain();
		await answer(chat);
		expect(await standing(chat)).toEqual({
			core: "resting",
			reason: "manual",
			row: "resting",
		});
		expect(await waitingFor(chat)).toEqual([]);
		expect((await pushesIn(chat)).at(-1)).toBe(push);
	});

	it("opens it once the Xolacer accepts, with no reason to rest left over", async () => {
		const chat = await askedAgain();
		await chat.xolacer.t.mutation(accept, { requestId: chat.requestId });
		expect(await standing(chat)).toEqual({ core: "open", row: "open" });
	});

	it("said no to twice, is told of once", async () => {
		const chat = await askedAgain();
		await sayNo(chat);
		await sayNo(chat);
		const pushes = await pushesIn(chat);
		expect(pushes.filter((type) => type === "chat_declined")).toHaveLength(1);
	});

	it("can't be said no to once it has lapsed, whatever was said before", async () => {
		const chat = await askedAgain();
		await sayNo(chat);
		vi.setSystemTime(NOW + DAY);
		await ask(chat);
		vi.setSystemTime(NOW + 5 * DAY);
		await chat.root.mutation(internal.xolacers.expiry.sweep, {});
		await expectCode(() => sayNo(chat), "chat_request_gone");
	});

	it("and declined, has the seeker wait 24 hours, however they try, but never the Xolacer", async () => {
		const chat = await askedAgain();
		await sayNo(chat);
		const until = NOW + DAY;
		vi.setSystemTime(until - 1);
		for (const again of [
			() => ask(chat),
			() => act(chat.seeker, pickBackUp, chat),
		]) {
			await expect(again()).rejects.toMatchObject({
				data: {
					code: "decline_cooldown",
					message: "You can ask them again later",
					until,
				},
			});
		}
		await act(chat.xolacer, pickBackUp, chat);
		// Their yes is newer than their no.
		await act(chat.xolacer, rest, chat);
		await act(chat.seeker, pickBackUp, chat);
		expect(await standing(chat)).toEqual({ core: "open", row: "open" });
	});

	it("and declined, isn't opened by an old build in that time either", async () => {
		const chat = await askedAgain();
		await sayNo(chat);
		const resume = () =>
			chat.seeker.t.mutation(api.xolacerChat.resumeConversation, {
				clientVersion: "1.20.0",
				conversationId: chat.requestId,
			});
		vi.stubEnv("CHAT_V1_LIVE", "false");
		vi.setSystemTime(NOW + DAY - 1);
		expect(await resume()).toEqual({ resumed: false });
		expect(await standing(chat)).toMatchObject({
			core: "resting",
			row: "resting",
		});
		vi.setSystemTime(NOW + DAY);
		expect(await resume()).toEqual({ resumed: true });
		expect(await standing(chat)).toEqual({ core: "open", row: "open" });
	});

	it("is over with the day, for asking and for picking up", async () => {
		const chat = await askedAgain();
		await sayNo(chat);
		vi.setSystemTime(NOW + DAY);
		await act(chat.seeker, pickBackUp, chat);
		await act(chat.xolacer, rest, chat);
		await ask(chat);
		expect(await waitingFor(chat)).toHaveLength(2);
	});

	it.each<[string, Side, typeof rest, object]>([
		[
			"the seeker picks it up",
			"seeker",
			pickBackUp,
			{ core: "open", row: "open" },
		],
		[
			"the Xolacer picks it up",
			"xolacer",
			pickBackUp,
			{ core: "open", row: "open" },
		],
		[
			"the Xolacer says it should rest",
			"xolacer",
			rest,
			{ core: "resting", row: "resting" },
		],
		["the Xolacer ends it", "xolacer", end, { core: "closed", row: "closed" }],
	])("waits no longer once %s", async (_, side, what, stands) => {
		const chat = await askedAgain();
		await act(chat[side], what, chat);
		expect(await waitingFor(chat)).toEqual([]);
		expect(await standing(chat)).toMatchObject(stands);
		expect((await standing(chat)).expires).toBeUndefined();
		// Nor does it lapse later, out of nowhere.
		const pushes = await pushesIn(chat);
		await lapse(chat);
		expect(await pushesIn(chat)).toEqual(pushes);
		expect(await standing(chat)).toMatchObject(stands);
		if (what === pickBackUp) {
			await chat.xolacer.t.mutation(accept, { requestId: chat.requestId });
			expect(await kindsFor(chat.seeker, chat)).not.toContain("asked_again");
		}
	});

	it("lapses, and isn't declined, when the Xolacer rests the chat after its time but before the sweep", async () => {
		const chat = await askedAgain();
		vi.setSystemTime(NOW + 2 * DAY);
		await act(chat.xolacer, rest, chat);
		expect(await standing(chat)).toEqual({
			core: "resting",
			reason: "manual",
			row: "resting",
		});
		const pushes = await pushesIn(chat);
		expect(pushes.at(-1)).toBe("chat_expired");
		expect(pushes).not.toContain("chat_declined");
		// The sweep has nothing left to say, and nothing keeps them waiting.
		await lapse(chat);
		expect(await pushesIn(chat)).toEqual(pushes);
		await act(chat.seeker, pickBackUp, chat);
		expect(await standing(chat)).toEqual({ core: "open", row: "open" });
	});
});

describe("the quiet sweep", () => {
	const sweep = ({ root }: Chat) =>
		root.mutation(internal.xolacers.quiet.sweep, {});

	it("rests a chat 14 days after its last message, and says nobody did it", async () => {
		const chat = await opened();
		vi.setSystemTime(NOW + DAY);
		await say(chat.seeker, chat);
		vi.setSystemTime(NOW + 15 * DAY - 1);
		await sweep(chat);
		expect(await standing(chat)).toMatchObject({ core: "open", row: "open" });

		vi.setSystemTime(NOW + 15 * DAY);
		await sweep(chat);
		await sweep(chat);
		// It rests already, so this is nobody's doing either.
		await act(chat.xolacer, rest, chat);
		expect(await standing(chat)).toEqual({
			core: "resting",
			reason: "quiet",
			row: "resting",
		});
		for (const side of SIDES) {
			expect(await eventsFor(chat[side], chat)).toMatchObject([
				{ kind: "accepted" },
				{ kind: "rested", mine: false, quiet: true },
			]);
		}
		expect(await pushesIn(chat)).toEqual(["chat_accepted"]);
	});

	it("gives one picked back up 14 days more", async () => {
		const chat = await opened();
		vi.setSystemTime(NOW + 20 * DAY);
		await sweep(chat);
		await act(chat.seeker, pickBackUp, chat);
		vi.setSystemTime(NOW + 34 * DAY - 1);
		await sweep(chat);
		expect(await standing(chat)).toMatchObject({ core: "open", row: "open" });
	});

	it("goes by nothing the others weren't told of, but never rests one as a message to it is checked", async () => {
		const chat = await opened();
		const { conversationId, root, seeker } = chat;
		vi.setSystemTime(NOW + 13 * DAY);
		const { _id } = await root.run((ctx) =>
			writeMessage(ctx, {
				authorProfileId: seeker.profileId,
				clientId: "held",
				conversationId,
				now: Date.now(),
				text: "Hi",
			})
		);
		await root.run((ctx) =>
			givePrivateCard(ctx, {
				beside: { conversationId, createdAt: Date.now(), seq: 1 },
				card: { kind: "safety_tips" },
				fallbackText: "Tips",
				now: Date.now(),
				to: seeker.profileId,
			})
		);
		vi.setSystemTime(NOW + 14 * DAY);
		await sweep(chat);
		expect(await standing(chat)).toMatchObject({ core: "open" });
		await root.run((ctx) => blockMessage(ctx, _id, "threat"));
		await sweep(chat);
		expect(await standing(chat)).toMatchObject({ core: "resting" });
	});

	it("stands down while Chat v1 is off, and the old one while it is on", async () => {
		const chat = await opened();
		await change(chat, { lastMessageAt: NOW });
		vi.setSystemTime(NOW + 20 * DAY);
		await chat.root.mutation(internal.xolacerChat.sweep, {});
		expect(await standing(chat)).toMatchObject({ core: "open", row: "open" });
		vi.stubEnv("CHAT_V1_LIVE", "false");
		await sweep(chat);
		expect(await standing(chat)).toMatchObject({ core: "open", row: "open" });
		await chat.root.mutation(internal.xolacerChat.sweep, {});
		expect(await standing(chat)).toEqual(QUIET);
	});

	it("doesn't rest at the switch one that was talking on the old chat until then", async () => {
		const chat = await opened();
		await change(chat, { lastMessageAt: NOW + 19 * DAY });
		vi.setSystemTime(NOW + 20 * DAY);
		await sweep(chat);
		expect(await standing(chat)).toMatchObject({ core: "open", row: "open" });
		vi.setSystemTime(NOW + 33 * DAY);
		await sweep(chat);
		expect(await standing(chat)).toMatchObject({ core: "resting" });
	});

	it("leaves one whose row is closed already", async () => {
		const chat = await opened();
		await change(chat, { closedReason: "blocked", status: "closed" });
		vi.setSystemTime(NOW + 20 * DAY);
		await sweep(chat);
		expect(await standing(chat)).toMatchObject({ core: "open", row: "closed" });
	});

	it("reaches one behind any number that it leaves open", async () => {
		const chat = await opened();
		const { conversationId, root } = chat;
		// Quieter for longer, and never to be rested: no Xolacer chat has them.
		await root.run(async (ctx) => {
			const found = await ctx.db.get("chat_conversations", conversationId);
			if (!found) {
				throw new Error("No conversation");
			}
			const { _creationTime, _id, ...conversation } = found;
			for (let n = 0; n < 120; n++) {
				await ctx.db.insert("chat_conversations", {
					...conversation,
					lastItemAt: NOW - DAY,
				});
			}
		});
		vi.setSystemTime(NOW + 14 * DAY);
		await sweep(chat);
		vi.setSystemTime(NOW + 14 * DAY + HOUR);
		// What is left it asks for itself.
		await vi.waitFor(async () =>
			expect(await standing(chat)).toMatchObject({ core: "resting" })
		);
		const later = (await allScheduledCalls(root)).filter(({ name }) =>
			name.endsWith("quiet:sweep")
		);
		// It goes on in the same list, not one that has grown meanwhile.
		expect(later.map(({ args }) => args.from)).toMatchObject([
			{ before: NOW },
			{ before: NOW },
		]);
	});
});

/** Where the row and the core are put, as a build on Stream alone used to leave them. */
async function split(
	chat: Chat,
	{ core, ...row }: Partial<Row> & { core: "open" | "resting" | "closed" }
) {
	await change(chat, row);
	await chat.root.run((ctx) =>
		ctx.db.patch("chat_conversations", chat.conversationId, { status: core })
	);
}

describe("what an old build does", () => {
	const old = api.xolacerChat;
	const args = ({ requestId }: Chat) => ({ conversationId: requestId });
	const oldRest = (chat: Chat) =>
		chat.xolacer.t.mutation(old.restConversation, args(chat));
	const oldResume = (chat: Chat, side: Side = "seeker") =>
		chat[side].t.mutation(old.resumeConversation, {
			...args(chat),
			clientVersion: "1.20.0",
		});
	const oldAsk = ({ seeker, xolacer }: Chat) =>
		seeker.t.mutation(old.requestConversation, {
			clientVersion: "1.20.0",
			xolacerProfileId: xolacer.profileId,
		});
	/** The end of `acceptRequest`, once Stream has the channel. */
	const oldAccept = (chat: Chat) =>
		chat.root.mutation(internal.xolacerChat.markAccepted, {
			...args(chat),
			streamChannelId: "xolacer_1",
		});
	/** While chat is still on Stream. Once it has moved, these are refused (`test/xolacerChat.test.ts`). */
	const switchOff = () => vi.stubEnv("CHAT_V1_LIVE", "false");
	const EITHER_WAY = ["true", "false"];
	/** What the two are told in the new chat. */
	const toldOf = (chat: Chat) => {
		vi.stubEnv("CHAT_V1_LIVE", "true");
		return kindsFor(chat.seeker, chat);
	};

	it.each(EITHER_WAY)("rests it in both, Chat v1 on: %s", async (live) => {
		const chat = await opened();
		vi.stubEnv("CHAT_V1_LIVE", live);
		expect(await oldRest(chat)).toBeNull();
		expect(await standing(chat)).toEqual({
			core: "resting",
			reason: "manual",
			row: "resting",
		});
		expect(await toldOf(chat)).toEqual(["accepted", "rested"]);
		await expectCode(() => say(chat.seeker, chat), "resting");
	});

	it.each(SIDES)("resumes it in both, by the %s", async (side) => {
		const chat = await rested();
		switchOff();
		vi.setSystemTime(NOW + HOUR);
		expect(await oldResume(chat, side)).toEqual({ resumed: true });
		expect(await standing(chat)).toEqual({ core: "open", row: "open" });
		expect(await toldOf(chat)).toEqual([
			"accepted",
			"rested",
			"picked_back_up",
		]);
		expect((await eventsFor(chat[side], chat)).at(-1)?.mine).toBe(true);
		await say(chat.seeker, chat);
	});

	it("resumes none where one blocked the other in the new chat", async () => {
		const chat = await rested();
		await chat.root.run((ctx) =>
			ctx.db.insert("chat_blocks", {
				blockedProfileId: chat.seeker.profileId,
				blockerProfileId: chat.xolacer.profileId,
				createdAt: NOW,
			})
		);
		switchOff();
		expect(await oldResume(chat)).toEqual({ resumed: false });
		expect(await standing(chat)).toMatchObject({
			core: "resting",
			row: "resting",
		});
	});

	it("reopens it in both, asked for as it rests", async () => {
		const chat = await rested();
		switchOff();
		expect(await oldAsk(chat)).toBe(chat.requestId);
		expect(await standing(chat)).toEqual({ core: "open", row: "open" });
		expect(await toldOf(chat)).toContain("picked_back_up");
	});

	it("accepts a second ask in both", async () => {
		const chat = await askedAgain();
		switchOff();
		await oldAccept(chat);
		expect(await standing(chat)).toEqual({ core: "open", row: "open" });
		expect(await toldOf(chat)).toEqual(["accepted", "rested", "asked_again"]);
	});

	it.each(EITHER_WAY)(
		"declines a second ask in both, Chat v1 on: %s",
		async (live) => {
			const chat = await askedAgain();
			vi.stubEnv("CHAT_V1_LIVE", live);
			await chat.xolacer.t.mutation(old.declineRequest, args(chat));
			expect(await standing(chat)).toMatchObject({
				core: "resting",
				row: "resting",
			});
		}
	);

	it("moves a chat that is on Stream alone as it always has, until an accept gives it a core", async () => {
		const chat = await opened();
		await change(chat, {
			conversationId: undefined,
			declinedAt: NOW - 3 * DAY,
		});
		switchOff();
		await oldRest(chat);
		expect((await standing(chat)).row).toBe("resting");
		vi.setSystemTime(NOW + HOUR);
		await oldResume(chat);
		const row = await chat.root.run((ctx) =>
			ctx.db.get("xolacer_conversations", chat.requestId)
		);
		expect(row).toMatchObject({
			declinedAt: NOW - 3 * DAY,
			lastMessageAt: NOW + HOUR,
			status: "open",
		});
		await change(chat, { status: "requested" });
		await oldAccept(chat);
		const made = await chat.root.run(
			async (ctx) =>
				(await ctx.db.get("xolacer_conversations", chat.requestId))
					?.conversationId
		);
		if (!made) {
			throw new Error("The accept made no conversation");
		}
		// The one from before is as it was: nothing led to it.
		expect(made).not.toBe(chat.conversationId);
		expect(await toldOf(chat)).toEqual(["accepted"]);
		expect(await standing({ ...chat, conversationId: made })).toEqual({
			core: "open",
			row: "open",
		});
	});
});

describe("the old sweep, with Chat v1 off", () => {
	const oldSweep = ({ root }: Chat) => {
		vi.stubEnv("CHAT_V1_LIVE", "false");
		return root.mutation(internal.xolacerChat.sweep, {});
	};

	it("goes by what was said in the new chat too, and comes back to it 14 days on", async () => {
		const chat = await opened();
		await change(chat, { lastMessageAt: NOW - DAY });
		vi.setSystemTime(NOW + 10 * DAY);
		await say(chat.seeker, chat);
		vi.setSystemTime(NOW + 20 * DAY);
		await oldSweep(chat);
		expect(await standing(chat)).toEqual({ core: "open", row: "open" });
		// Out of the way of the others: a sweep reads the quietest 100.
		expect(
			await chat.root.run(
				async (ctx) =>
					(await ctx.db.get("xolacer_conversations", chat.requestId))
						?.lastMessageAt
			)
		).toBe(NOW + 10 * DAY);
		vi.setSystemTime(NOW + 24 * DAY + 1);
		await oldSweep(chat);
		expect(await standing(chat)).toEqual(QUIET);
	});
});

describe("a pair whose row and core had come to disagree", () => {
	/** As each came about, before the old functions moved both. */
	const RESTED_ALONE = { core: "open", status: "resting" } as const;
	const RESUMED_ALONE = { core: "resting", status: "open" } as const;
	const DECLINED_ALONE = {
		closedReason: "declined",
		core: "open",
		declinedAt: NOW - 2 * DAY,
		status: "closed",
	} as const;
	const ALL = [
		["rested alone", RESTED_ALONE],
		["resumed alone", RESUMED_ALONE],
		["declined alone", DECLINED_ALONE],
	] as const;
	const quiet = ({ root }: Chat) =>
		root.mutation(internal.xolacers.quiet.sweep, {});

	it.each(ALL)("agrees again once it is put to rest (%s)", async (_, how) => {
		const chat = await opened();
		await split(chat, how);
		await act(chat.xolacer, rest, chat);
		expect(await standing(chat)).toEqual({
			core: "resting",
			reason: "manual",
			row: "resting",
		});
		// They are told only of what changes for them.
		expect(await kindsFor(chat.seeker, chat)).toEqual(
			how.core === "resting" ? ["accepted"] : ["accepted", "rested"]
		);
	});

	it.each(ALL)("agrees again once it is picked up (%s)", async (_, how) => {
		const chat = await opened();
		await split(chat, how);
		await act(chat.seeker, pickBackUp, chat);
		expect(await standing(chat)).toEqual({ core: "open", row: "open" });
		expect(await kindsFor(chat.seeker, chat)).toEqual(
			how.core === "open" ? ["accepted"] : ["accepted", "picked_back_up"]
		);
	});

	it.each(ALL)("agrees again once it is ended (%s)", async (_, how) => {
		const chat = await opened();
		await split(chat, how);
		await act(chat.xolacer, end, chat);
		expect(await standing(chat)).toEqual({
			closedReason: "xolacer_left",
			core: "closed",
			row: "closed",
		});
	});

	it("is ended in the row too, where only the core was, and says so once", async () => {
		const chat = await opened();
		await act(chat.xolacer, end, chat);
		await change(chat, { closedReason: undefined, status: "open" });
		await act(chat.xolacer, end, chat);
		expect(await standing(chat)).toEqual({
			closedReason: "xolacer_left",
			core: "closed",
			row: "closed",
		});
		expect(await kindsFor(chat.seeker, chat)).toEqual(["accepted", "ended"]);
	});

	it("leaves a request that waits in an ended chat to be answered, and its answer", async () => {
		const chat = await opened();
		await act(chat.xolacer, end, chat);
		await change(chat, {
			closedReason: undefined,
			requestExpiresAt: NOW + 2 * DAY,
			requestedAt: NOW,
			status: "requested",
		});
		await act(chat.xolacer, end, chat);
		expect(await standing(chat)).toMatchObject({ row: "requested" });
		await chat.xolacer.t.mutation(decline, { requestId: chat.requestId });
		await act(chat.xolacer, end, chat);
		expect(await standing(chat)).toEqual({
			closedReason: "declined",
			core: "closed",
			row: "closed",
		});
	});

	it("counts for no place of its own as it is picked up", async () => {
		const chat = await opened();
		await split(chat, RESUMED_ALONE);
		await openMore(chat, chat.seeker, "userProfileId", 2);
		await act(chat.seeker, pickBackUp, chat);
		expect(await standing(chat)).toEqual({ core: "open", row: "open" });
	});

	it("is held to the limits, though both can write there already", async () => {
		const chat = await opened();
		await split(chat, RESTED_ALONE);
		await openMore(chat, chat.seeker, "userProfileId", 3);
		await expectCode(() => act(chat.seeker, pickBackUp, chat), "seeker_limit");
	});

	it.each([
		["the Xolacer declines", "manual"],
		["nobody answers", "quiet"],
	])("rests in both when it is asked for again and %s", async (why) => {
		const chat = await opened();
		await split(chat, RESTED_ALONE);
		await ask(chat);
		if (why === "nobody answers") {
			vi.setSystemTime(NOW + 3 * DAY);
			await chat.root.mutation(internal.xolacers.expiry.sweep, {});
		} else {
			await chat.xolacer.t.mutation(decline, { requestId: chat.requestId });
		}
		expect(await standing(chat)).toMatchObject({
			core: "resting",
			row: "resting",
		});
		expect((await eventsFor(chat.xolacer, chat)).at(-1)).toMatchObject({
			kind: "rested",
			mine: why === "the Xolacer declines",
		});
	});

	it("answers a request waiting where the core is open, once the Xolacer rests it", async () => {
		const chat = await opened();
		await split(chat, RESTED_ALONE);
		await ask(chat);
		await act(chat.xolacer, rest, chat);
		expect(await standing(chat)).toMatchObject({
			core: "resting",
			row: "resting",
		});
		expect((await pushesIn(chat)).at(-1)).toBe("chat_declined");
	});

	it.each(ALL)("is reached by the quiet sweep (%s)", async (_, how) => {
		const chat = await opened();
		await split(chat, how);
		vi.setSystemTime(NOW + 14 * DAY);
		await quiet(chat);
		await vi.waitFor(async () => expect(await standing(chat)).toEqual(QUIET));
	});

	it("is reached behind any number of open chats that agree", async () => {
		const chat = await opened();
		await openMore(chat, chat.seeker, "userProfileId", 120);
		await split(chat, RESUMED_ALONE);
		// Last in the index.
		await change(chat, { lastMessageAt: NOW - 14 * DAY });
		await quiet(chat);
		await vi.waitFor(async () => expect(await standing(chat)).toEqual(QUIET));
	});

	it("is all that is looked for, and only while Chat v1 is on", async () => {
		const chat = await opened();
		const mend = () => chat.root.mutation(internal.xolacers.quiet.mend, {});
		await mend();
		expect(await standing(chat)).toEqual({ core: "open", row: "open" });
		await split(chat, RESUMED_ALONE);
		vi.stubEnv("CHAT_V1_LIVE", "false");
		await mend();
		expect(await standing(chat)).toMatchObject({ row: "open" });
	});

	it("keeps a request that waits, whatever the sweep finds", async () => {
		const chat = await opened();
		await split(chat, RESTED_ALONE);
		vi.setSystemTime(NOW + 14 * DAY);
		await ask(chat);
		await quiet(chat);
		expect(await standing(chat)).toMatchObject({
			core: "open",
			row: "requested",
		});
	});
});

describe.each([
	["resting", rest],
	["ended", end],
])("in a chat that is %s", (code, what) => {
	/** One where each has said something before it stopped. */
	async function stopped() {
		const chat = await opened();
		const mine = await say(chat.seeker, chat, "Mine");
		const theirs = await say(chat.xolacer, chat, "Theirs");
		await act(chat.xolacer, what, chat);
		return { ...chat, mine: mine.itemId, theirs: theirs.itemId };
	}

	it("nobody can send, edit, react or be seen typing", async () => {
		const chat = await stopped();
		const { conversationId, mine, seeker, theirs, xolacer } = chat;
		await expectCode(() => say(seeker, chat), code);
		await expectCode(
			() =>
				seeker.t.mutation(api.chat.messages.edit, {
					conversationId,
					itemId: mine,
					text: "Changed",
				}),
			code
		);
		await expectCode(
			() =>
				seeker.t.mutation(api.chat.messages.react, {
					conversationId,
					emoji: "🙏",
					itemId: theirs,
				}),
			code
		);
		await seeker.t.mutation(api.chat.typing.set, {
			conversationId,
			typedAt: NOW,
		});
		expect(
			await xolacer.t.query(api.chat.typing.get, { conversationId })
		).toBeFalsy();
	});

	it("they can still read, delete their own, mute and archive", async () => {
		const chat = await stopped();
		const { conversationId, mine, seeker, theirs } = chat;
		await seeker.t.mutation(api.chat.reads.markRead, {
			conversationId,
			throughItemId: theirs,
		});
		expect(await rowFor(seeker, chat)).toMatchObject({
			markedUnread: false,
			unread: 0,
		});
		await seeker.t.mutation(api.chat.messages.remove, {
			conversationId,
			itemId: mine,
		});
		await seeker.t.mutation(api.chat.states.mute, {
			conversationId,
			duration: "always",
		});
		await seeker.t.mutation(api.chat.states.archive, { conversationId });
		expect(
			await seeker.t.query(api.chat.states.get, { conversationId })
		).toMatchObject({ archived: true, mute: {} });
	});

	it("the row still says when the last message was, and which of them is its Xolacer", async () => {
		const chat = await stopped();
		for (const side of SIDES) {
			expect(await rowFor(chat[side], chat)).toMatchObject({
				lastItem: { type: "event" },
				lastMessageAt: NOW,
			});
			expect(
				await chat[side].t.query(api.chat.reads.thread, {
					conversationId: chat.conversationId,
				})
			).toMatchObject({ role: side });
		}
	});

	it("goes back to the event when what wasn't sent is deleted, or was said before", async () => {
		const chat = await opened();
		const { conversationId, seeker } = chat;
		const { itemId } = await say(seeker, chat, "Not this");
		await chat.root.run((ctx) =>
			ctx.db.patch("chat_items", itemId, {
				blockReason: "threat",
				state: "blocked",
			})
		);
		await act(chat.xolacer, what, chat);
		expect((await rowFor(seeker, chat))?.lastItem?.itemId).toBe(itemId);
		await seeker.t.mutation(api.chat.messages.remove, {
			conversationId,
			itemId,
		});
		expect((await rowFor(seeker, chat))?.lastItem?.type).toBe("event");

		const other = await opened();
		const first = await say(other.seeker, other, "Not this");
		await other.root.run((ctx) =>
			ctx.db.patch("chat_items", first.itemId, {
				blockReason: "threat",
				state: "blocked",
			})
		);
		await say(other.seeker, other, "This");
		await act(other.xolacer, what, other);
		expect((await rowFor(other.seeker, other))?.lastItem?.type).toBe("event");
	});

	it("what is unread stays, and only a resting one is on the badge", async () => {
		const chat = await stopped();
		const isResting = code === "resting";
		expect(await rowFor(chat.seeker, chat)).toMatchObject({
			markedUnread: !isResting,
			status: isResting ? "resting" : "closed",
			unread: isResting ? 1 : 0,
		});
		expect(await chat.seeker.t.query(api.chat.reads.badge, {})).toMatchObject({
			unread: isResting ? 1 : 0,
		});
	});
});

it("calls only a chat that rests quiet when nobody did it", async () => {
	const chat = await opened();
	await chat.root.run((ctx) =>
		addEvent(ctx, {
			conversationId: chat.conversationId,
			event: { kind: "ended" },
			fallbackText: "This chat has ended",
			now: Date.now(),
		})
	);
	expect((await eventsFor(chat.seeker, chat)).at(-1)?.quiet).toBeUndefined();
});
