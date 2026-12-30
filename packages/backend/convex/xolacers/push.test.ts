// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { lock } from "../chat/core/lock";
import { REQUEST_EXPIRY_MS } from "../lib/conversationGating";
import { stopped, strangers } from "../test/asking.helpers";
import type { SeededUser } from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";
import {
	PUSH_CLOCK,
	phoneOf,
	registerPushes,
	runPushes,
	takePushes,
} from "../test/push.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
vi.mock("../presence", async (original) => ({
	...(await original<typeof import("../presence")>()),
	presentProfileIds: async () => new Set(),
}));
vi.mock("../revenuecat", async () =>
	(await import("../test/mocks.helpers")).revenuecatMock()
);

const HEARD = { channelId: "chat_reach", sound: "reach.wav" };
const MESSAGE = { channelId: "chat_message", sound: "message.wav" };
const MINUTE = 60_000;
const CAMPER = /^Camper \w{4}$/;

/** Both have a phone of each kind. */
async function pair() {
	const both = await strangers();
	registerPushes(both.root);
	for (const who of ["seeker", "xolacer"] as const) {
		await phoneOf(both[who], `${who}-new`, "2.0.0");
		await phoneOf(both[who], `${who}-old`);
	}
	return both;
}
type Pair = Awaited<ReturnType<typeof pair>>;

const ask = ({ seeker, xolacer }: Pair) =>
	seeker.t.mutation(internal.xolacers.requests.request, {
		xolacerProfileId: xolacer.profileId,
	});

async function requestId({ root }: Pair) {
	const row = await root.run((ctx) =>
		ctx.db.query("xolacer_conversations").first()
	);
	if (!row) {
		throw new Error("Nobody asked");
	}
	return row._id;
}

const pushesTo = async ({ root }: Pair, phone: string) => {
	await runPushes(root);
	return await takePushes(root, phone);
};

const wantsNoName = ({ t }: SeededUser) =>
	t.mutation(api.preferences.update, {
		notificationChatPreviews: "none",
	});

/** Asked and accepted, with those pushes out of the way. */
async function openPair() {
	const both = await pair();
	await ask(both);
	const conversationId = await both.xolacer.t.mutation(
		api.xolacers.requests.accept,
		{ requestId: await requestId(both) }
	);
	await runPushes(both.root);
	for (const phone of [
		"seeker-new",
		"seeker-old",
		"xolacer-new",
		"xolacer-old",
	]) {
		await takePushes(both.root, phone);
	}
	return { ...both, conversationId };
}

beforeEach(() => {
	vi.useFakeTimers({
		now: Date.UTC(2026, 11, 29, 12),
		toFake: [...PUSH_CLOCK],
	});
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

describe("the push of a request", () => {
	it("goes to the Xolacer, and to an old build just as before", async () => {
		const both = await pair();
		await ask(both);
		const id = await requestId(both);
		const [push, ...more] = await pushesTo(both, "xolacer-new");
		expect(more).toEqual([]);
		const name = push?.title;
		expect(name).toMatch(CAMPER);
		const said = {
			body: "Wants to talk, accept when you have space",
			title: name,
		};
		expect(push).toEqual({
			...HEARD,
			...said,
			badge: 0,
			collapseId: id,
			data: { requestId: id, type: "chat_request" },
			priority: "high",
			tag: id,
		});
		expect(await takePushes(both.root, "xolacer-old")).toEqual([
			{ ...HEARD, ...said, data: { conversationId: id, type: "chat_request" } },
		]);
		expect(await takePushes(both.root, "seeker-new")).toEqual([]);
	});

	it("says so itself on an Android phone that shows only messages itself", async () => {
		const both = await pair();
		await phoneOf(both.xolacer, "xolacer-new", "2.0.0", {
			canShowMessages: true,
			platform: "android",
		});
		await ask(both);
		expect(await pushesTo(both, "xolacer-new")).toMatchObject([
			{ body: expect.any(String), title: expect.any(String), ...HEARD },
		]);
	});

	it("names nobody for a Xolacer who wants no name", async () => {
		const both = await pair();
		await wantsNoName(both.xolacer);
		await ask(both);
		expect(await pushesTo(both, "xolacer-new")).toMatchObject([
			{
				body: "Someone wants to talk, accept when you have space",
				title: "Xolace",
			},
		]);
	});

	it("doesn't go out once it was answered, ran out or its camper left, or to someone banned", async () => {
		const both = await pair();
		await ask(both);
		await both.xolacer.t.mutation(api.xolacers.requests.decline, {
			requestId: await requestId(both),
		});
		expect(await pushesTo(both, "xolacer-new")).toEqual([]);

		const late = await pair();
		await ask(late);
		vi.setSystemTime(Date.now() + REQUEST_EXPIRY_MS);
		expect(await pushesTo(late, "xolacer-new")).toEqual([]);

		const left = await pair();
		await ask(left);
		const leftId = await requestId(left);
		await left.root.run((ctx) =>
			ctx.db.patch("xolacer_conversations", leftId, {
				userDeletedAt: Date.now(),
			})
		);
		expect(await pushesTo(left, "xolacer-new")).toEqual([]);

		const others = await pair();
		await ask(others);
		await stopped(others.xolacer);
		expect(await pushesTo(others, "xolacer-new")).toEqual([]);
	});
});

describe("the push of an answer", () => {
	it("to a yes names the chat it opens, and an old build is still led to Connect", async () => {
		const both = await pair();
		await ask(both);
		const id = await requestId(both);
		const conversationId = await both.xolacer.t.mutation(
			api.xolacers.requests.accept,
			{ requestId: id }
		);
		const said = {
			body: "Has space for you, your conversation is open",
			title: "River",
		};
		expect(await pushesTo(both, "seeker-new")).toEqual([
			{
				...HEARD,
				...said,
				badge: 0,
				collapseId: id,
				data: { conversationId, requestId: id, type: "chat_accepted" },
				priority: "high",
				tag: id,
			},
		]);
		expect(await takePushes(both.root, "seeker-old")).toEqual([
			{ ...HEARD, ...said, data: { type: "chat_accepted" } },
		]);
	});

	const SINCE: Record<
		string,
		(both: Pair, conversationId: Id<"chat_conversations">) => Promise<unknown>
	> = {
		"been laid to rest": ({ xolacer }, conversationId) =>
			xolacer.t.mutation(api.xolacers.lifecycle.rest, { conversationId }),
		"been locked": ({ root }, conversationId) =>
			root.run((ctx) => lock(ctx, conversationId, { at: Date.now() })),
		ended: ({ xolacer }, conversationId) =>
			xolacer.t.mutation(api.xolacers.lifecycle.end, { conversationId }),
	};
	it.each(Object.entries(SINCE))(
		"to a yes doesn't go out once the chat has %s",
		async (_, happens) => {
			const both = await pair();
			await ask(both);
			const conversationId = await both.xolacer.t.mutation(
				api.xolacers.requests.accept,
				{ requestId: await requestId(both) }
			);
			await happens(both, conversationId);
			expect(await pushesTo(both, "seeker-new")).toEqual([]);
		}
	);

	it("never says another answer than theirs", async () => {
		const both = await pair();
		await ask(both);
		const id = await requestId(both);
		await both.xolacer.t.mutation(api.xolacers.requests.decline, {
			requestId: id,
		});
		await pushesTo(both, "seeker-new");
		await both.root.mutation(internal.xolacers.push.answer, {
			requestId: id,
			type: "chat_expired",
		});
		expect(await takePushes(both.root, "seeker-new")).toEqual([]);
	});

	it.each([
		[
			"chat_declined",
			"That conversation didn't open. Other xolacers are available.",
		],
		[
			"chat_expired",
			"That request timed out without an answer. Other xolacers are here.",
		],
	])("says %s in the same words whatever they chose", async (type, body) => {
		const both = await pair();
		await wantsNoName(both.seeker);
		await ask(both);
		const id = await requestId(both);
		await runPushes(both.root);
		if (type === "chat_declined") {
			await both.xolacer.t.mutation(api.xolacers.requests.decline, {
				requestId: id,
			});
		} else {
			vi.setSystemTime(Date.now() + REQUEST_EXPIRY_MS);
			await both.root.mutation(internal.xolacers.expiry.sweep, {});
		}
		expect(await pushesTo(both, "seeker-new")).toEqual([
			{
				...MESSAGE,
				badge: 0,
				body,
				collapseId: id,
				data: { requestId: id, type },
				priority: "high",
				tag: id,
				title: "Xolace",
			},
		]);
		expect(await takePushes(both.root, "seeker-old")).toEqual([
			{
				...MESSAGE,
				body,
				data: { conversationId: id, type },
				title: "Xolace",
			},
		]);
	});

	it("doesn't go out once their phone has shown it", async () => {
		const both = await pair();
		await ask(both);
		const id = await requestId(both);
		await both.xolacer.t.mutation(api.xolacers.requests.decline, {
			requestId: id,
		});
		await both.seeker.t.mutation(api.xolacers.requests.answersShown, {
			requestIds: [id],
		});
		expect(await pushesTo(both, "seeker-new")).toEqual([]);
	});
});

describe("with Chat v1 off", () => {
	it("an old build is told as before, and a build with Chat v1 in it nothing", async () => {
		vi.stubEnv("CHAT_V1_LIVE", "false");
		const both = await pair();
		await both.root.run((ctx) =>
			ctx.db.insert("xolacer_conversations", {
				camperTag: "AB12",
				requestedAt: Date.now(),
				status: "requested",
				userProfileId: both.seeker.profileId,
				xolacerProfileId: both.xolacer.profileId,
			})
		);
		const id = await requestId(both);
		await both.root.mutation(internal.xolacerChat.markAccepted, {
			conversationId: id,
			streamChannelId: `xolacer_${id}`,
		});
		await runPushes(both.root);
		expect(await takePushes(both.root, "seeker-old")).toEqual([
			{
				...HEARD,
				body: "Has space for you, your conversation is open",
				data: { conversationId: id, type: "chat_accepted" },
				title: "River",
			},
		]);
		expect(await takePushes(both.root, "seeker-new")).toEqual([]);
	});
});

describe("the push of a chat that is picked back up", () => {
	const rest = ({
		conversationId,
		xolacer,
	}: Awaited<ReturnType<typeof openPair>>) =>
		xolacer.t.mutation(api.xolacers.lifecycle.rest, { conversationId });
	const pickBackUp = (who: SeededUser, conversationId: string) =>
		who.t.mutation(api.xolacers.lifecycle.pickBackUp, {
			conversationId: conversationId as never,
		});

	it("goes to the other one, and to no old build, which can't show it", async () => {
		const both = await openPair();
		const { conversationId } = both;
		await rest(both);
		expect(await runPushes(both.root)).toBe(0);
		await pickBackUp(both.xolacer, conversationId);
		expect(await pushesTo(both, "seeker-new")).toEqual([
			{
				...MESSAGE,
				badge: 0,
				body: "Picked your chat back up",
				collapseId: conversationId,
				data: { conversationId, type: "chat_picked_back_up" },
				priority: "high",
				tag: conversationId,
				title: "River",
			},
		]);
		for (const phone of ["seeker-old", "xolacer-new", "xolacer-old"]) {
			expect(await takePushes(both.root, phone)).toEqual([]);
		}
	});

	describe("within two minutes, as the Xolacer writes", () => {
		/** Resting, then picked back up, and the seeker's phone told of one of those. */
		const nextAfterReading = async (event: "picked_back_up" | "rested") => {
			const both = await openPair();
			const conversationId = both.conversationId as never;
			const { root, seeker, xolacer } = both;
			await rest(both);
			await pickBackUp(xolacer, conversationId);
			expect(await pushesTo(both, "seeker-new")).toHaveLength(1);
			const { page } = await seeker.t.query(api.chat.reads.items, {
				conversationId,
				paginationOpts: { cursor: null, numItems: 5 },
			});
			await seeker.t.mutation(api.chat.reads.markRead, {
				conversationId,
				throughItemId: page.find((item) => item.event?.kind === event)
					?.itemId as never,
			});
			vi.setSystemTime(Date.now() + 30_000);
			const { itemId } = await xolacer.t.mutation(api.chat.messages.send, {
				clientId: "after",
				conversationId,
				text: "Hello again",
			});
			await root.mutation(internal.chat.moderation.check.failOpen, { itemId });
			return await pushesTo(both, "seeker-new");
		};

		it("sounds for someone who has seen it in the chat", async () => {
			expect(await nextAfterReading("picked_back_up")).toMatchObject([
				{ body: "Sent you a message", title: "River" },
			]);
		});

		it("changes only the number for a read from before it, told late", async () => {
			expect(await nextAfterReading("rested")).toEqual([
				{ badge: 1, data: { type: "badge" } },
			]);
		});
	});

	it("can't be made to sound again and again, nor in a muted chat", async () => {
		const both = await openPair();
		const { conversationId } = both;
		for (const _ of [1, 2, 3]) {
			await rest(both);
			await pickBackUp(both.xolacer, conversationId);
			await runPushes(both.root);
		}
		expect(await takePushes(both.root, "seeker-new")).toHaveLength(1);

		vi.setSystemTime(Date.now() + 3 * MINUTE);
		await both.seeker.t.mutation(api.chat.states.mute, {
			conversationId,
			duration: "always",
		});
		await rest(both);
		await pickBackUp(both.xolacer, conversationId);
		expect(await pushesTo(both, "seeker-new")).toEqual([]);
	});

	it("doesn't go out once it rests again", async () => {
		const both = await openPair();
		await rest(both);
		await pickBackUp(both.xolacer, both.conversationId);
		await rest(both);
		expect(await pushesTo(both, "seeker-new")).toEqual([]);
	});
});
