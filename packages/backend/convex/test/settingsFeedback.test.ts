// @vitest-environment edge-runtime
/**
 * Settings' "Send feedback" is product feedback (#1068, ADR 0010). Builds
 * before #1068 still send it as reflection feedback of type `general`; the
 * backend saves it into `product_feedback` instead, as kind `general`, from
 * "settings", with what the old build can't say marked "unknown". The
 * one-off migration moves the `general` rows already saved there. Failure
 * modes: an old build's note lands in the reflection table, loses its alert,
 * or changes the call's answer; the other reflection types move too; the
 * migration loses a row's words, time or owner, keeps the original, or moves
 * a row twice.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { scheduled, scheduledCalls } from "./fixtures.helpers";
import { asNewUser, type SeededUser } from "./harness.helpers";
import { aggregatesMock, posthogMock, rateLimiterMock } from "./mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));

const NOTE = "The breathing one helped. Could it run a bit longer?";
const FROM_SETTINGS = {
	appVersion: "unknown",
	platform: "unknown",
	route: "settings",
	themeName: "unknown",
};

beforeEach(() => {
	vi.stubEnv("FEEDBACK_ALERT_TO", "feedback@xolaceinc.com");
});

afterEach(() => {
	vi.unstubAllEnvs();
});

const productRows = (user: SeededUser) =>
	user.root.run((ctx) => ctx.db.query("product_feedback").collect());
const reflectionRows = (user: SeededUser) =>
	user.root.run((ctx) => ctx.db.query("feedback").collect());

describe("feedback.submit from a build before #1068", () => {
	it("saves a general note as product feedback from Settings, not reflection feedback", async () => {
		const user = await asNewUser();

		const answer = await user.t.mutation(api.feedback.submit, {
			text: NOTE,
			type: "general",
		});

		expect(answer).toBe("ok");
		expect(await reflectionRows(user)).toHaveLength(0);
		const [item, ...rest] = await productRows(user);
		expect(rest).toHaveLength(0);
		expect(item).toMatchObject({
			context: FROM_SETTINGS,
			emotionalProfileId: user.profileId,
			kind: "general",
			status: "new",
			text: NOTE,
		});
		expect(item?.mayContact).toBeUndefined();
	});

	it("tells the feedback inbox about it, like any other item", async () => {
		const user = await asNewUser();
		await user.t.mutation(api.feedback.submit, { text: NOTE, type: "general" });

		const [item] = await productRows(user);
		const alert = scheduled(
			await scheduledCalls(user.root),
			"productFeedback/alert:send"
		);
		expect(alert?.args).toEqual({ feedbackId: item?._id });
	});

	it("still refuses a note with no words", async () => {
		const user = await asNewUser();

		await expect(
			user.t.mutation(api.feedback.submit, { text: "   ", type: "general" })
		).rejects.toThrow("Text is required for general feedback");
		expect(await productRows(user)).toHaveLength(0);
	});

	it("keeps saving the reflection loop's own types in the reflection table", async () => {
		const user = await asNewUser();

		const answer = await user.t.mutation(api.feedback.submit, {
			selectedOption: "life_is_heavy",
			type: "mood_heavier",
		});

		expect(answer).toBe("ok");
		expect(await productRows(user)).toHaveLength(0);
		expect(await reflectionRows(user)).toMatchObject([
			{ selectedOption: "life_is_heavy", type: "mood_heavier" },
		]);
	});
});

describe("migrations:moveGeneralFeedback", () => {
	const OLD = Date.UTC(2026, 7, 3, 9);

	async function seedOldRows(user: SeededUser) {
		return await user.root.run(async (ctx) => ({
			anonymized: await ctx.db.insert("feedback", {
				createdAt: OLD + 1,
				type: "general",
			}),
			general: await ctx.db.insert("feedback", {
				createdAt: OLD,
				emotionalProfileId: user.profileId,
				text: NOTE,
				type: "general",
			}),
			mood: await ctx.db.insert("feedback", {
				createdAt: OLD + 2,
				emotionalProfileId: user.profileId,
				selectedOption: "life_is_heavy",
				type: "mood_heavier",
			}),
		}));
	}

	const migrate = (user: SeededUser) =>
		user.root.mutation(internal.migrations.moveGeneralFeedback, {
			batchSize: 100,
			cursor: null,
			dryRun: false,
			oneBatchOnly: true,
		});

	it("moves every general row with its words, time and owner, and deletes the original", async () => {
		const user = await asNewUser();
		const ids = await seedOldRows(user);

		await migrate(user);

		const moved = (await productRows(user)).sort(
			(a, b) => a.createdAt - b.createdAt
		);
		expect(moved).toMatchObject([
			{
				context: FROM_SETTINGS,
				createdAt: OLD,
				emotionalProfileId: user.profileId,
				kind: "general",
				status: "new",
				text: NOTE,
			},
			{ context: FROM_SETTINGS, createdAt: OLD + 1, kind: "general", text: "" },
		]);
		expect(moved[1]?.emotionalProfileId).toBeUndefined();
		expect(moved.every((m) => m.mayContact === undefined)).toBe(true);
		const left = await reflectionRows(user);
		expect(left.map((r) => r._id)).toEqual([ids.mood]);
	});

	it("moves nothing on a second run", async () => {
		const user = await asNewUser();
		await seedOldRows(user);

		await migrate(user);
		await migrate(user);

		expect(await productRows(user)).toHaveLength(2);
		expect(await reflectionRows(user)).toHaveLength(1);
	});

	it("sends the inbox no alert for old rows", async () => {
		const user = await asNewUser();
		await seedOldRows(user);

		await migrate(user);

		expect(
			scheduled(await scheduledCalls(user.root), "productFeedback/alert:send")
		).toBeUndefined();
	});
});
