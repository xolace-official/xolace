// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";
import { awardAchievement } from "./award";
import { backfillProfile } from "./backfill";

vi.mock("../lib/aggregates", () => aggregatesMock());

const firstStreamMessageAt =
	vi.fn<(channelId: string, userId: string) => Promise<number | null>>();
vi.mock("../integrations/stream", async (orig) => ({
	...(await orig<typeof import("../integrations/stream")>()),
	firstStreamMessageAt: (channelId: string, userId: string) =>
		firstStreamMessageAt(channelId, userId),
}));

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 9, 1, 12);
const ago = (days: number) => NOW - days * DAY;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	firstStreamMessageAt.mockReset();
});
afterEach(() => vi.useRealTimers());

async function existingUser(n = 1, root?: SeededUser["root"]) {
	const user = await asNewUser(n, root);
	await user.root.run(async (ctx) => {
		const rows = await ctx.db
			.query("user_achievements")
			.withIndex("by_emotionalProfileId_and_earnedAt", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect();
		for (const row of rows) {
			await ctx.db.delete("user_achievements", row._id);
		}
		await ctx.db.patch("emotional_profiles", user.profileId, {
			achievementPushCheck: undefined,
			achievementsBackfilledAt: undefined,
			createdAt: ago(60),
			sparkBalance: undefined,
			sparksEarned: undefined,
		});
	});
	return user;
}

const profile = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db.get("emotional_profiles", user.profileId)
	) as Promise<Doc<"emotional_profiles">>;

const backfill = (user: SeededUser) =>
	user.root.run(async (ctx) => {
		const doc = await ctx.db.get("emotional_profiles", user.profileId);
		if (doc) {
			await backfillProfile(ctx, doc);
		}
	});

const rows = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("user_achievements")
			.withIndex("by_emotionalProfileId_and_earnedAt", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);
const row = async (user: SeededUser, achievementId: string) =>
	(await rows(user)).find((r) => r.achievementId === achievementId);

const completedSession = (user: SeededUser, completedAt: number) =>
	user.root.run((ctx) =>
		ctx.db.insert("sessions", {
			completedAt,
			createdAt: completedAt,
			emotionalProfileId: user.profileId,
			entryType: "open_prompt",
			kept: true,
			state: "completed",
			updatedAt: completedAt,
		})
	);

async function finishedReads(user: SeededUser, finishedAt: number[]) {
	await user.root.run(async (ctx) => {
		for (const [i, at] of finishedAt.entries()) {
			const entryId = await ctx.db.insert("library_entries", {
				active: true,
				dek: "d",
				kind: "advice",
				lastReviewedAt: 1,
				primarySubject: "anxiety",
				readMin: 4,
				reuse: "original",
				slug: `piece-${i}`,
				title: "t",
			});
			await ctx.db.insert("library_reads", {
				emotionalProfileId: user.profileId,
				entryId,
				finishedAt: at,
				helped: false,
				lastReadAt: at,
				saved: false,
			});
		}
	});
}

describe("backfillProfile", () => {
	it("credits both spark counters with exactly what the rows carry", async () => {
		const user = await existingUser();
		await completedSession(user, ago(10));
		await user.root.run((ctx) =>
			ctx.db.patch("emotional_profiles", user.profileId, { longestStreak: 7 })
		);

		await backfill(user);

		const total = (await rows(user)).reduce((sum, r) => sum + r.sparks, 0);
		expect(total).toBeGreaterThan(0);
		expect(await profile(user)).toMatchObject({
			sparkBalance: total,
			sparksEarned: total,
		});
	});

	it("stamps the profile, and a re-run changes nothing", async () => {
		const user = await existingUser();
		await completedSession(user, ago(10));
		await backfill(user);
		const stamped = await profile(user);
		const before = await rows(user);
		expect(stamped.achievementsBackfilledAt).toBe(NOW);

		await finishedReads(user, [ago(1)]);
		vi.setSystemTime(NOW + DAY);
		await backfill(user);

		expect(await rows(user)).toEqual(before);
		expect(await profile(user)).toMatchObject({
			achievementsBackfilledAt: stamped.achievementsBackfilledAt,
			sparkBalance: stamped.sparkBalance,
			sparksEarned: stamped.sparksEarned,
		});
	});

	it("leaves a live row alone and credits nothing for it", async () => {
		const user = await existingUser();
		await completedSession(user, ago(10));
		await user.root.run((ctx) =>
			ctx.db.insert("user_achievements", {
				achievementId: "first-session",
				earnedAt: ago(2),
				emotionalProfileId: user.profileId,
				source: "live",
				sparks: 10,
			})
		);

		await backfill(user);

		expect(await row(user, "first-session")).toMatchObject({
			earnedAt: ago(2),
			source: "live",
		});
		const backfilled = (await rows(user)).filter(
			(r) => r.source === "backfill"
		);
		expect((await profile(user)).sparksEarned).toBe(
			backfilled.reduce((sum, r) => sum + r.sparks, 0)
		);
	});

	it("moves an award from before the stamp back to its real date, crediting nothing again", async () => {
		const user = await existingUser();
		await completedSession(user, ago(40));
		await user.root.run((ctx) =>
			awardAchievement(ctx, user.profileId, "first-session", ago(1))
		);

		await backfill(user);

		expect(await row(user, "first-session")).toMatchObject({
			earnedAt: ago(40),
			source: "backfill",
		});
		const total = (await rows(user)).reduce((sum, r) => sum + r.sparks, 0);
		expect(await profile(user)).toMatchObject({
			sparkBalance: total,
			sparksEarned: total,
		});
	});
});

describe("backfillXolacerChats", () => {
	const accepted = (
		user: SeededUser,
		xolacerProfileId: Id<"emotional_profiles">,
		channel: string
	) =>
		user.root.run((ctx) =>
			ctx.db.insert("xolacer_conversations", {
				acceptedAt: ago(20),
				requestedAt: ago(21),
				status: "open",
				streamChannelId: channel,
				userProfileId: user.profileId,
				xolacerProfileId,
			})
		);
	const run = (user: SeededUser) =>
		user.root.action(internal.achievements.backfill.backfillXolacerChats, {});

	it("skips a seeker who earned it live, and awards nothing on a failed call or no message", async () => {
		const live = await existingUser(1);
		const failed = await existingUser(2, live.root);
		const silent = await existingUser(3, live.root);
		await live.root.run((ctx) =>
			ctx.db.insert("user_achievements", {
				achievementId: "first-xolacer-chat",
				earnedAt: ago(1),
				emotionalProfileId: live.profileId,
				source: "live",
				sparks: 10,
			})
		);
		await accepted(live, failed.profileId, "chan-live");
		await accepted(failed, live.profileId, "chan-failed");
		await accepted(silent, live.profileId, "chan-silent");
		firstStreamMessageAt.mockImplementation((channel) => {
			if (channel === "chan-failed") {
				return Promise.reject(new Error("Stream down"));
			}
			return Promise.resolve(channel === "chan-silent" ? null : ago(30));
		});
		vi.spyOn(console, "warn").mockImplementation(() => undefined);

		await run(live);

		expect(firstStreamMessageAt).not.toHaveBeenCalledWith(
			"chan-live",
			expect.anything()
		);
		expect(await row(live, "first-xolacer-chat")).toMatchObject({
			earnedAt: ago(1),
			source: "live",
		});
		expect(await row(failed, "first-xolacer-chat")).toBeUndefined();
		expect(await row(silent, "first-xolacer-chat")).toBeUndefined();
	});
});
