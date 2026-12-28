// @vitest-environment edge-runtime
/** When Chat v1 first went on, and the chats that have older messages than it can show. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { openChat, requestedPair } from "../test/fixtures.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 10, 12);

const live = (on: boolean) => vi.stubEnv("CHAT_V1_LIVE", String(on));

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
	live(false);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

type Pair = Awaited<ReturnType<typeof requestedPair>>;
type Root = Pair["root"];

const runCron = (root: Root) => root.mutation(internal.chat.cutover.record, {});
const flips = (root: Root) =>
	root.run(async (ctx) =>
		(await ctx.db.query("chat_cutover").collect()).map((row) => row.flippedAt)
	);

/** Accepted by an old build. */
async function streamChat() {
	const pair = await requestedPair();
	await oldAccept(pair);
	return pair;
}
const oldAccept = ({ requestId, root }: Pair) =>
	root.mutation(internal.xolacerChat.markAccepted, {
		conversationId: requestId,
		streamChannelId: "xolacer_1",
	});

/** What each of the two is told, seeker first. */
async function earlierFor({ requestId, root, seeker, xolacer }: Pair) {
	const conversationId = await root.run(
		async (ctx) =>
			(await ctx.db.get("xolacer_conversations", requestId))?.conversationId
	);
	const told: (boolean | undefined)[] = [];
	for (const { t } of [seeker, xolacer]) {
		const thread = await t.query(api.chat.reads.thread, {
			conversationId: conversationId ?? "",
		});
		told.push(thread?.historyBeforeFlip);
	}
	return told;
}

describe("when Chat v1 first went on", () => {
	it("is written once, and stays when it goes off and on again", async () => {
		const { root } = await requestedPair();
		await runCron(root);
		expect(await flips(root)).toEqual([]);

		live(true);
		await runCron(root);
		expect(await flips(root)).toEqual([NOW]);

		for (const [days, on] of [
			[1, true],
			[2, false],
			[3, true],
		] as const) {
			vi.setSystemTime(NOW + days * DAY);
			live(on);
			await runCron(root);
		}
		expect(await flips(root)).toEqual([NOW]);
	});
});

describe("a chat with older messages than Chat v1 can show", () => {
	it("says so to both, before the time is written and after", async () => {
		const pair = await streamChat();
		live(true);
		expect(await earlierFor(pair)).toEqual([true, true]);
		vi.setSystemTime(NOW + HOUR);
		await runCron(pair.root);
		expect(await earlierFor(pair)).toEqual([true, true]);
	});

	it("still does once a second ask was accepted in the new chat", async () => {
		const pair = await streamChat();
		vi.setSystemTime(NOW + HOUR);
		live(true);
		await runCron(pair.root);
		vi.setSystemTime(NOW + DAY);
		await pair.root.run((ctx) =>
			ctx.db.patch("xolacer_conversations", pair.requestId, {
				requestedAt: NOW + DAY,
				status: "requested",
			})
		);
		await pair.xolacer.t.mutation(api.xolacers.requests.accept, {
			requestId: pair.requestId,
		});
		expect(await earlierFor(pair)).toEqual([true, true]);
	});

	it("is never one made in the new chat, in its first minute either", async () => {
		live(true);
		const chat = await openChat();
		expect(await earlierFor(chat)).toEqual([undefined, undefined]);
		vi.setSystemTime(NOW + HOUR);
		await runCron(chat.root);
		expect(await earlierFor(chat)).toEqual([undefined, undefined]);
	});

	it("nor one made since, when an old build accepted a second ask in it", async () => {
		live(true);
		vi.setSystemTime(NOW + DAY);
		const chat = await openChat();
		// As if the cron had found the switch on the day before.
		vi.setSystemTime(NOW);
		await runCron(chat.root);
		live(false);
		await chat.root.run((ctx) =>
			ctx.db.patch("xolacer_conversations", chat.requestId, {
				status: "requested",
			})
		);
		await oldAccept(chat);
		live(true);
		expect(await earlierFor(chat)).toEqual([undefined, undefined]);
	});
});
