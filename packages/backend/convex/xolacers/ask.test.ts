// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { declare, seedWith, stopped, strangers } from "../test/asking.helpers";
import { becomeXolacer, expectCode } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	chatCheckMock,
	posthogMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";

vi.mock("../chat/moderation/check", (original) =>
	chatCheckMock(original<typeof import("../chat/moderation/check")>)
);
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../presence", async (orig) => ({
	...(await orig<typeof import("../presence")>()),
	presentProfileIds: async () => new Set(),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => h.plus));

const h = vi.hoisted(() => ({ plus: false }));

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 10, 12);
const { accept, decline, requestNow } = api.xolacers.requests;
const { directory, profile } = api.xolacers.roster;

type Row = Doc<"xolacer_conversations">;
type Pair = Awaited<ReturnType<typeof strangers>>;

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

const askFor = ({ seeker, xolacer }: Pair) =>
	seeker.t.action(requestNow, { xolacerProfileId: xolacer.profileId });
const pageOf = ({ seeker, xolacer }: Pair) =>
	seeker.t.query(profile, { xolacerProfileId: xolacer.profileId });
async function cardOf({ seeker, xolacer }: Pair) {
	const { xolacers } = await seeker.t.query(directory, {});
	return xolacers.find((x) => x.xolacerProfileId === xolacer.profileId);
}

/** The pair's row, whichever way round. */
const row = (
	{ root }: Pair,
	from: SeededUser,
	to: SeededUser,
	fields: Partial<Row>
) =>
	root.run((ctx) =>
		ctx.db.insert("xolacer_conversations", {
			requestedAt: NOW,
			status: "closed",
			userProfileId: from.profileId,
			xolacerProfileId: to.profileId,
			...fields,
		})
	);
const between = (pair: Pair, fields: Partial<Row>) =>
	row(pair, pair.seeker, pair.xolacer, fields);
const blockedIn = ({ root }: Pair, blocker: SeededUser, blocked: SeededUser) =>
	root.run((ctx) =>
		ctx.db.insert("chat_blocks", {
			blockedProfileId: blocked.profileId,
			blockerProfileId: blocker.profileId,
			createdAt: 0,
		})
	);
const account = (
	{ root, xolacer }: Pair,
	fields: Partial<Pick<Doc<"users">, "accountStatus" | "isXolacer">>
) => root.run((ctx) => ctx.db.patch("users", xolacer.userId, fields));

/** An accepted chat, that the Xolacer has let rest. */
async function resting(pair: Pair) {
	const requestId = await askFor(pair);
	const conversationId = await pair.xolacer.t.mutation(accept, { requestId });
	await pair.xolacer.t.mutation(api.xolacers.lifecycle.rest, {
		conversationId,
	});
	return conversationId;
}

type Given = (pair: Pair) => Promise<unknown>;
const WAITING = { requestExpiresAt: NOW + 48 * HOUR, state: "requested" };

/** Where asking works, or has worked already. */
const ASKED: [string, Given, object][] = [
	["have never talked", async () => undefined, { state: "can" }],
	["asked and wait", askFor, WAITING],
	[
		"asked while the Xolacer has since filled up",
		async (pair) => {
			await askFor(pair);
			await seedWith(pair.xolacer, "xolacerProfileId", 8, {});
		},
		WAITING,
	],
	[
		"asked, and Xolace has since stopped the seeker",
		async (pair) => {
			await askFor(pair);
			await stopped(pair.seeker, "restrict");
		},
		WAITING,
	],
	[
		"asked on an old build",
		(pair) => between(pair, { status: "requested" }),
		WAITING,
	],
	[
		"are talking",
		async (pair) =>
			pair.xolacer.t.mutation(accept, { requestId: await askFor(pair) }),
		{ state: "accepted" },
	],
	["have a chat that rests", resting, { state: "can" }],
	[
		"wait on asking again in a chat that rests",
		async (pair) => {
			await resting(pair);
			await askFor(pair);
		},
		WAITING,
	],
	[
		"got no answer in time",
		(pair) => between(pair, { closedReason: "expired" }),
		{ state: "expired" },
	],
	[
		"got no answer in time, which nothing has swept up yet",
		(pair) => between(pair, { requestExpiresAt: NOW, status: "requested" }),
		{ state: "expired" },
	],
	[
		"were told not now a day ago",
		(pair) =>
			between(pair, { closedReason: "declined", declinedAt: NOW - DAY }),
		{ state: "can" },
	],
];

/** Where it doesn't: what each is on the card and the page, and what asking all the same says. */
const REFUSED: [string, Given, object, string][] = [
	[
		"were told not now, up to the last moment",
		(pair) =>
			between(pair, { closedReason: "declined", declinedAt: NOW - DAY + 1 }),
		{ state: "cooldown", until: NOW + 1 },
		"decline_cooldown",
	],
	[
		"were told not now, in a chat that rests",
		async (pair) => {
			await resting(pair);
			const requestId = await askFor(pair);
			await pair.xolacer.t.mutation(decline, { requestId });
		},
		{ state: "cooldown", until: NOW + DAY },
		"decline_cooldown",
	],
	[
		"had a chat the Xolacer ended",
		(pair) => between(pair, { closedReason: "xolacer_left" }),
		{ state: "left" },
		"xolacer_left",
	],
	[
		"found the Xolacer full",
		(pair) => seedWith(pair.xolacer, "xolacerProfileId", 8, {}),
		{ state: "not_taking" },
		"not_taking",
	],
	[
		"have as many chats as a seeker can",
		(pair) => seedWith(pair.seeker, "userProfileId", 3, {}),
		{ max: 3, state: "seeker_limit" },
		"seeker_limit",
	],
	[
		"wait on as many as a seeker can",
		(pair) =>
			seedWith(pair.seeker, "userProfileId", 2, { status: "requested" }),
		{ max: 2, state: "pending_limit" },
		"pending_limit",
	],
	[
		"rest, while the seeker has as many chats as they can",
		async (pair) => {
			await resting(pair);
			await seedWith(pair.seeker, "userProfileId", 3, {});
		},
		{ max: 3, state: "seeker_limit" },
		"seeker_limit",
	],
	[
		"have the seeker restricted, which goes before all but a request that waits",
		async (pair) => {
			await stopped(pair.seeker, "restrict");
			await seedWith(pair.xolacer, "xolacerProfileId", 8, {});
		},
		{ state: "restricted", until: NOW + DAY },
		"restricted",
	],
	[
		"have the Xolacer restricted, who couldn't say yes",
		(pair) => stopped(pair.xolacer, "restrict"),
		{ state: "not_taking" },
		"not_taking",
	],
	[
		"ended, whatever the seeker's own limit",
		async (pair) => {
			await between(pair, { closedReason: "xolacer_left" });
			await seedWith(pair.seeker, "userProfileId", 3, {});
		},
		{ state: "left" },
		"xolacer_left",
	],
];

/** Not on the roster, and nobody's page: which of these it is can't be told. */
const GONE: [string, Given][] = [
	["is no longer a Xolacer", (pair) => account(pair, { isXolacer: false })],
	["was suspended", (pair) => account(pair, { accountStatus: "suspended" })],
	["is banned from chat", (pair) => stopped(pair.xolacer)],
	["blocked them", (pair) => blockedIn(pair, pair.xolacer, pair.seeker)],
	["they blocked", (pair) => blockedIn(pair, pair.seeker, pair.xolacer)],
	[
		"has a blocked chat with them",
		(pair) => between(pair, { closedReason: "blocked" }),
	],
	[
		"once asked them, in a chat now blocked",
		(pair) => row(pair, pair.xolacer, pair.seeker, { closedReason: "blocked" }),
	],
];

describe("`ask`, on the card and on the page, is what asking does", () => {
	it.each(ASKED)("for two who %s", async (_, given, ask) => {
		const pair = await strangers();
		await given(pair);
		expect((await cardOf(pair))?.ask).toEqual(ask);
		expect((await pageOf(pair))?.ask).toEqual(ask);
		// An id back, asked anew or before.
		expect(await askFor(pair)).toEqual(expect.any(String));
	});

	it.each(REFUSED)("for two who %s", async (_, given, ask, code) => {
		const pair = await strangers();
		await given(pair);
		expect((await cardOf(pair))?.ask).toEqual(ask);
		expect((await pageOf(pair))?.ask).toEqual(ask);
		await expectCode(() => askFor(pair), code);
	});

	it.each(GONE)("for a Xolacer who %s, who is gone", async (_, given) => {
		const pair = await strangers();
		await given(pair);
		expect(await cardOf(pair)).toBeUndefined();
		expect(await pageOf(pair)).toBeNull();
		await expectCode(() => askFor(pair), "not_taking");
	});

	it("for a Xolacer who paused: off the roster, and their page says so", async () => {
		const pair = await strangers();
		await pair.xolacer.t.mutation(api.xolacers.myProfile.setActive, {
			active: false,
		});
		expect(await cardOf(pair)).toBeUndefined();
		expect(await pageOf(pair)).toMatchObject({ ask: { state: "not_taking" } });
		await expectCode(() => askFor(pair), "not_taking");
	});

	it("is nothing on their own page", async () => {
		const pair = await strangers();
		const own = { ...pair, seeker: pair.xolacer };
		expect(await cardOf(own)).toBeUndefined();
		expect(await pageOf(own)).toMatchObject({ ask: null, isSelf: true });
		await expectCode(() => askFor(own), "own_profile");
	});

	it("says nothing of an age that isn't known", async () => {
		const pair = await strangers();
		const unknown = { ...pair, seeker: await asNewUser(3, pair.root) };
		expect((await cardOf(unknown))?.ask).toEqual({ state: "can" });
		await expectCode(() => askFor(unknown), "age_required");
	});
});

describe("a restricted Xolacer", () => {
	it("looks like one who is full, on the card and on the page", async () => {
		const pair = await strangers();
		const seen = async () => [await cardOf(pair), await pageOf(pair)];
		await stopped(pair.xolacer, "restrict");
		const restricted = await seen();
		expect(restricted).toMatchObject([
			{ atCapacity: true },
			{ available: false },
		]);
		await pair.root.run(async (ctx) => {
			const [{ _id }] = await ctx.db.query("moderation_restrictions").collect();
			await ctx.db.delete("moderation_restrictions", _id);
		});
		expect(await seen()).not.toEqual(restricted);
		await seedWith(pair.xolacer, "xolacerProfileId", 8, {});
		expect(await seen()).toEqual(restricted);
	});

	it("looks so to an older build too, but only once Chat v1 is on", async () => {
		const pair = await strangers();
		const { profileId: xolacerProfileId } = pair.xolacer;
		const isAvailable = async () =>
			(
				await pair.seeker.t.query(api.xolacerChat.xolacerProfile, {
					xolacerProfileId,
				})
			)?.available;
		expect(await isAvailable()).toBe(true);
		await stopped(pair.xolacer, "restrict");
		expect(await isAvailable()).toBe(false);
		vi.setSystemTime(NOW + DAY);
		expect(await isAvailable()).toBe(true);
		vi.setSystemTime(NOW);
		vi.stubEnv("CHAT_V1_LIVE", "false");
		expect(await isAvailable()).toBe(true);
	});
});

describe("the page", () => {
	it("leads to the chat: open, or resting", async () => {
		const pair = await strangers();
		expect(await pageOf(pair)).not.toHaveProperty("conversationId");
		const requestId = await askFor(pair);
		expect(await pageOf(pair)).not.toHaveProperty("conversationId");
		const conversationId = await pair.xolacer.t.mutation(accept, { requestId });
		expect(await pageOf(pair)).toMatchObject({ conversationId });
		await pair.xolacer.t.mutation(api.xolacers.lifecycle.rest, {
			conversationId,
		});
		expect(await pageOf(pair)).toMatchObject({ conversationId });
	});

	it("stays while they talk, whatever became of the Xolacer", async () => {
		const pair = await strangers();
		const requestId = await askFor(pair);
		await pair.xolacer.t.mutation(accept, { requestId });
		await account(pair, { isXolacer: false });
		expect(await pageOf(pair)).toMatchObject({ ask: { state: "accepted" } });
		expect(await cardOf(pair)).toBeUndefined();
	});
});

describe("the roster", () => {
	it("says once what stops the seeker asking anyone", async () => {
		const pair = await strangers();
		const anyone = async (seeker: SeededUser) =>
			(await seeker.t.query(directory, {})).askAnyone;
		expect(await anyone(pair.seeker)).toBeNull();

		await seedWith(pair.seeker, "userProfileId", 2, { status: "requested" });
		expect(await anyone(pair.seeker)).toEqual({
			max: 2,
			state: "pending_limit",
		});
		await seedWith(pair.seeker, "userProfileId", 3, {});
		expect(await anyone(pair.seeker)).toEqual({
			max: 3,
			state: "seeker_limit",
		});
		await stopped(pair.seeker, "restrict");
		expect(await anyone(pair.seeker)).toEqual({
			state: "restricted",
			until: NOW + DAY,
		});
		await stopped(pair.seeker);
		expect(await anyone(pair.seeker)).toEqual({ state: "banned" });
	});

	it("says whether the seeker has Plus", async () => {
		const { seeker } = await strangers();
		expect(await seeker.t.query(directory, {})).toMatchObject({
			hasPlus: false,
		});
		h.plus = true;
		expect(await seeker.t.query(directory, {})).toMatchObject({
			hasPlus: true,
		});
	});

	it("is full though the first of them can't be shown", async () => {
		const pair = await strangers();
		const [first] = await pair.root.run((ctx) =>
			ctx.db.query("xolacer_profiles").collect()
		);
		const { _creationTime, _id, ...fields } = first;
		await pair.root.run(async (ctx) => {
			// No account at all, so nobody approved them.
			for (let n = 0; n < 60; n++) {
				const { emotionalProfileId } =
					(await ctx.db.get("users", pair.seeker.userId)) ?? {};
				const emotional = await ctx.db.get(
					"emotional_profiles",
					emotionalProfileId as Id<"emotional_profiles">
				);
				const {
					_creationTime: _at,
					_id: _was,
					...copy
				} = emotional as Doc<"emotional_profiles">;
				await ctx.db.insert("xolacer_profiles", {
					...fields,
					emotionalProfileId: await ctx.db.insert("emotional_profiles", copy),
				});
			}
		});
		const last = await asNewUser(3, pair.root);
		await becomeXolacer(last);
		const { xolacers } = await pair.seeker.t.query(directory, {});
		expect(xolacers.map((x) => x.xolacerProfileId)).toEqual([
			pair.xolacer.profileId,
			last.profileId,
		]);
	});

	it("runs by the server's clock, whatever the phone's says", async () => {
		const pair = await strangers();
		await between(pair, { closedReason: "declined", declinedAt: NOW });
		const later = { now: NOW + 2 * DAY };
		const { xolacers } = await pair.seeker.t.query(directory, later);
		expect(xolacers[0].ask).toMatchObject({ state: "cooldown" });
		expect(
			await pair.seeker.t.query(profile, {
				...later,
				xolacerProfileId: pair.xolacer.profileId,
			})
		).toMatchObject({ ask: { state: "cooldown" } });
	});

	it("waits for Chat v1", async () => {
		const pair = await strangers();
		await declare(pair.xolacer);
		vi.stubEnv("CHAT_V1_LIVE", "false");
		await expectCode(() => pair.seeker.t.query(directory, {}), "not_live");
		await expectCode(() => pageOf(pair), "not_live");
	});
});
