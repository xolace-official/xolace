// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { becomeXolacer } from "./fixtures.helpers";
import { asNewUser, type SeededUser } from "./harness.helpers";
import { aggregatesMock, posthogMock } from "./mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 10, 12);

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

async function people(xolacers = 1) {
	const seeker = await asNewUser(1);
	const others: SeededUser[] = [];
	for (let n = 0; n < xolacers; n++) {
		const xolacer = await asNewUser(n + 2, seeker.root);
		await becomeXolacer(xolacer);
		others.push(xolacer);
	}
	return { others, root: seeker.root, seeker, xolacer: others[0] };
}

const ask = (seeker: SeededUser, xolacer: SeededUser) =>
	seeker.t.mutation(api.xolacerChat.requestConversation, {
		xolacerProfileId: xolacer.profileId,
	});

const seedRow = (
	seeker: SeededUser,
	xolacer: SeededUser,
	row: Partial<Doc<"xolacer_conversations">>
) =>
	seeker.root.run((ctx) =>
		ctx.db.insert("xolacer_conversations", {
			requestedAt: NOW - 3 * DAY,
			status: "closed",
			userProfileId: seeker.profileId,
			xolacerProfileId: xolacer.profileId,
			...row,
		})
	);

/** What shipped builds, on Stream, are told: these words and codes can't change (store-gap). */
describe("asking for a chat on a shipped build", () => {
	it("answers with the same request, asked twice", async () => {
		const { root, seeker, xolacer } = await people();
		const first = await ask(seeker, xolacer);
		expect(await ask(seeker, xolacer)).toBe(first);
		expect(
			await root.run((ctx) => ctx.db.get("xolacer_conversations", first))
		).toMatchObject({
			camperTag: expect.any(String),
			origin: "direct",
			requestedAt: NOW,
			status: "requested",
		});
	});

	it("opens a resting chat at once, with no request", async () => {
		const { root, seeker, xolacer } = await people();
		const id = await seedRow(seeker, xolacer, { status: "resting" });
		expect(await ask(seeker, xolacer)).toBe(id);
		expect(
			await root.run((ctx) => ctx.db.get("xolacer_conversations", id))
		).toMatchObject({ status: "open" });
	});

	it.each([
		["that was blocked", { closedReason: "blocked" as const }],
		["the Xolacer left", { closedReason: "xolacer_left" as const }],
	])("refuses a chat %s", async (_, row) => {
		const { seeker, xolacer } = await people();
		await seedRow(seeker, xolacer, row);
		await expect(ask(seeker, xolacer)).rejects.toThrow(
			"This conversation can no longer be reopened"
		);
	});

	it("says until when after a decline", async () => {
		const { seeker, xolacer } = await people();
		const declinedAt = NOW - HOUR;
		await seedRow(seeker, xolacer, { closedReason: "declined", declinedAt });
		await expect(ask(seeker, xolacer)).rejects.toMatchObject({
			data: { code: "decline_cooldown", until: declinedAt + DAY },
		});
	});

	it("refuses a Xolacer who paused, and themself", async () => {
		const { root, seeker, xolacer } = await people();
		await expect(ask(xolacer, xolacer)).rejects.toThrow(
			"Cannot request a conversation with yourself"
		);
		await root.run(async (ctx) => {
			const row = await ctx.db.query("xolacer_profiles").first();
			if (row) {
				await ctx.db.patch("xolacer_profiles", row._id, { active: false });
			}
		});
		await expect(ask(seeker, xolacer)).rejects.toThrow(
			"This xolacer is not taking conversations right now"
		);
	});

	it("refuses a third request waiting, and a fourth chat open", async () => {
		const { others, root, seeker } = await people(4);
		const [first, second, third, fourth] = others;
		const waiting = [await ask(seeker, first), await ask(seeker, second)];
		await expect(ask(seeker, third)).rejects.toMatchObject({
			data: { code: "pending_request_limit", max: 2 },
		});
		await root.run(async (ctx) => {
			for (const id of waiting) {
				await ctx.db.patch("xolacer_conversations", id, { status: "open" });
			}
		});
		await seedRow(seeker, third, { status: "open" });
		await expect(ask(seeker, fourth)).rejects.toMatchObject({
			data: { code: "open_conversation_limit", max: 3, party: "seeker" },
		});
	});
});

describe("the sweep of chats on Stream", () => {
	it("rests one that went quiet, and none made on the new chat", async () => {
		const { others, root, seeker } = await people(2);
		const quiet = await seedRow(seeker, others[0], {
			lastMessageAt: NOW - 15 * DAY,
			status: "open",
			streamChannelId: "xolacer_1",
		});
		const onCore = await seedRow(seeker, others[1], { status: "open" });
		await root.mutation(internal.xolacerChat.sweep, {});
		const statusOf = (id: typeof quiet) =>
			root.run(
				async (ctx) =>
					(await ctx.db.get("xolacer_conversations", id))?.status ?? null
			);
		expect(await statusOf(quiet)).toBe("resting");
		expect(await statusOf(onCore)).toBe("open");
	});

	it("rests none while Chat v1 is live, where a quiet one may be talking", async () => {
		vi.stubEnv("CHAT_V1_LIVE", "true");
		const { root, seeker, xolacer } = await people();
		const quiet = await seedRow(seeker, xolacer, {
			lastMessageAt: NOW - 15 * DAY,
			status: "open",
			streamChannelId: "xolacer_1",
		});
		await root.mutation(internal.xolacerChat.sweep, {});
		expect(
			await root.run((ctx) => ctx.db.get("xolacer_conversations", quiet))
		).toMatchObject({ status: "open" });
	});
});
