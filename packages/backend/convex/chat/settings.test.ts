// @vitest-environment edge-runtime
/** The one-time intro: once a person, and what it says about the old chat. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { ERROR_CODES } from "../lib/shared";
import {
	becomeXolacer,
	expectCode,
	openChat,
	requestedPair,
} from "../test/fixtures.helpers";
import {
	asNewUser,
	makeIdentity,
	type SeededUser,
} from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());

const introFor = ({ t }: SeededUser) => t.query(api.chat.settings.intro, {});
const goOn = ({ t }: SeededUser, as = 1) =>
	t.mutation(api.chat.settings.introSeen, {
		clerkUserId: makeIdentity(as).subject,
	});

beforeEach(() => {
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => vi.unstubAllEnvs();
});

describe("the intro", () => {
	it("has been seen once they go on from it, whatever else they set before or after", async () => {
		const camper = await asNewUser(1);
		await camper.t.mutation(api.chat.settings.setReadReceipts, { on: false });
		expect((await introFor(camper)).seen).toBe(false);

		await goOn(camper);
		expect((await introFor(camper)).seen).toBe(true);
		expect(await camper.t.query(api.chat.settings.get, {})).toEqual({
			readReceipts: false,
		});

		await camper.t.mutation(api.chat.settings.setReadReceipts, { on: true });
		expect((await introFor(camper)).seen).toBe(true);
	});

	it("isn't seen by whoever is signed in by the time a phone's word of it gets out", async () => {
		const camper = await asNewUser(1);
		const next = await asNewUser(2, camper.root);
		await expectCode(() => goOn(next, 1), ERROR_CODES.chatWrongAccount);
		expect((await introFor(next)).seen).toBe(false);
		expect((await introFor(camper)).seen).toBe(false);
	});
});

describe("whether they had chats before", () => {
	/** A chat on Stream alone, then carried over, unless told not to. */
	async function oldChat(
		row: Partial<Doc<"xolacer_conversations">> = {},
		carriedOver = true
	) {
		const pair = await requestedPair();
		await pair.root.run((ctx) =>
			ctx.db.patch("xolacer_conversations", pair.requestId, {
				acceptedAt: 0,
				status: "open",
				streamChannelId: "xolacer_1",
				...row,
			})
		);
		if (carriedOver) {
			await pair.root.mutation(internal.migrations.carryOverChats, {
				cursor: null,
				dryRun: false,
				oneBatchOnly: true,
			});
		}
		return pair;
	}
	/** Whether there is anything in their list, or archived. */
	const hasAny = async ({ t }: SeededUser) =>
		(await t.query(api.chat.reads.inbox, {})).length +
			(await t.query(api.chat.reads.archivedCount, {})).count >
		0;
	const gone = { closedReason: "expired", status: "closed" } as const;

	it.each<[string, Parameters<typeof oldChat>, [boolean, boolean]]>([
		["one that is open", [], [true, true]],
		["one that rests", [{ status: "resting" }], [true, true]],
		[
			"one that is archived",
			[{ archivedByUserAt: Date.UTC(2100, 0) }],
			[true, true],
		],
		[
			"one the seeker deleted",
			[{ ...gone, deletedByUser: true }],
			[false, true],
		],
		[
			"one the Xolacer deleted",
			[{ ...gone, deletedByXolacer: true }],
			[true, false],
		],
		["one that wasn't carried over", [{}, false], [false, false]],
		[
			"one that was blocked, by nobody on record",
			[{ closedReason: "blocked", status: "closed" }],
			[false, false],
		],
	])("agrees with their list: %s", async (_, args, had) => {
		const { seeker, xolacer } = await oldChat(...args);
		for (const [n, who] of [seeker, xolacer].entries()) {
			expect((await introFor(who)).hadOldChats).toBe(had[n]);
			expect(await hasAny(who)).toBe(had[n]);
		}
	});

	it("a Xolacer whose only one ended as the seeker blocked them had none", async () => {
		const pair = await oldChat({}, false);
		vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
		await pair.seeker.t.mutation(internal.xolacerChat.markBlocked, {
			conversationId: pair.requestId,
		});
		await pair.root.mutation(internal.migrations.carryOverChats, {
			cursor: null,
			dryRun: false,
			oneBatchOnly: true,
		});
		expect((await introFor(pair.xolacer)).hadOldChats).toBe(false);
		expect(await hasAny(pair.xolacer)).toBe(false);
		expect((await introFor(pair.seeker)).hadOldChats).toBe(true);
	});

	it("they hadn't, with only a request, one that was declined, or a chat from now", async () => {
		const { requestId, root, seeker, xolacer } = await requestedPair();
		expect((await introFor(seeker)).hadOldChats).toBe(false);
		expect((await introFor(xolacer)).hadOldChats).toBe(false);

		await root.run((ctx) =>
			ctx.db.patch("xolacer_conversations", requestId, {
				closedReason: "declined",
				status: "closed",
			})
		);
		expect((await introFor(seeker)).hadOldChats).toBe(false);

		const other = await asNewUser(3, root);
		await becomeXolacer(other);
		await openChat({ seeker, xolacer: other });
		expect((await introFor(seeker)).hadOldChats).toBe(false);
		expect((await introFor(other)).hadOldChats).toBe(false);
	});
});
