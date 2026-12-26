// @vitest-environment edge-runtime
/** The one-time intro: once a person, and what it says about the old chat. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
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
	/** As `xolacerChat.markAccepted` leaves the row: a chat on Stream. */
	async function oldChat(ended = false) {
		const pair = await requestedPair();
		await pair.root.run((ctx) =>
			ctx.db.patch("xolacer_conversations", pair.requestId, {
				acceptedAt: 0,
				status: ended ? "closed" : "open",
				streamChannelId: "xolacer_1",
				...(ended && { closedReason: "blocked" as const, deletedByUser: true }),
			})
		);
		return pair;
	}

	it.each([
		["one that is open", false],
		["one that has ended, and is gone from their list", true],
	])("both had: %s", async (_, ended) => {
		const { seeker, xolacer } = await oldChat(ended);
		expect((await introFor(seeker)).hadOldChats).toBe(true);
		expect((await introFor(xolacer)).hadOldChats).toBe(true);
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
