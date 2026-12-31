// @vitest-environment edge-runtime
/**
 * The reminder of a kept question, for someone Telegram reaches and push doesn't. Failure
 * modes: it never goes there; its button opens the app but not the question; the chat
 * says which question; a retry goes to someone who has turned such reminders off since.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../../_generated/api";
import {
	cancelWelcome,
	seedMetadata,
	seedSession,
} from "../../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../../test/mocks.helpers";
import {
	backend,
	configure,
	DAY,
	failNext,
	forgetCalls,
	HOUR,
	linkChat,
	processSoon,
	SITE_URL,
	STRANGER_CHAT,
	sent,
	setTelegram,
	stubTelegramEachTest,
} from "./telegram.helpers";

const pushes = vi.hoisted(() => [] as unknown[]);
vi.mock("../../posthog", () => ({ posthog: { capture: vi.fn() } }));
vi.mock("../../lib/aggregates", () => aggregatesMock());
vi.mock("../../revenuecat", () => revenuecatMock(false));
vi.mock("../../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../../lib/pushNotifications")>()),
	sendPushToProfile: (_ctx: unknown, args: unknown) => {
		pushes.push(args);
		return Promise.resolve(1);
	},
}));

stubTelegramEachTest();

const { keep, offer, remind } = api.keptQuestions;

beforeEach(() => vi.stubEnv("KEPT_QUESTIONS_ENABLED", "true"));
afterEach(() => vi.unstubAllEnvs());

const setNotifications = (
	{ profileId, root }: SeededUser,
	change: { enabled?: boolean; gentleReturn: boolean }
) =>
	root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
			.unique();
		if (!prefs) {
			throw new Error("no preferences row");
		}
		await ctx.db.patch("preferences", prefs._id, {
			notifications: { ...prefs.notifications, ...change },
		});
	});

/** Someone with a linked chat and push off, who kept a question. */
async function keptOne() {
	const user = await asNewUser();
	const { profileId, root, t } = user;
	backend(root);
	const secret = await configure(root);
	await setTelegram(user, { enabled: true, plan: "free" });
	await linkChat(user, secret);
	await cancelWelcome(root);
	const sessionId = await seedSession(root, profileId, {
		confirmationState: "confirmed",
		safeguardLevel: "none",
		state: "completed",
	});
	await seedMetadata(root, sessionId, profileId, { safeguardLevel: "none" });
	await root.run(async (ctx) => {
		const comeBackQuestionId = await ctx.db.insert("opening_questions", {
			active: true,
			comeBack: true,
			editedBy: "admin",
			text: "What has changed since the funeral?",
			updatedAt: Date.now(),
		});
		await ctx.db.patch("sessions", sessionId, { comeBackQuestionId });
	});
	await setNotifications(user, { enabled: false, gentleReturn: true });
	await t.mutation(keep.keep, { sessionId });
	return { ...user, sessionId };
}

it("goes to a linked chat once, with a button to the question it doesn't name", async () => {
	const { root, sessionId, t } = await keptOne();
	expect(await t.query(offer.get, { sessionId })).toMatchObject({
		remindBy: ["telegram"],
	});
	await t.mutation(remind.choose, { on: true, sessionId });
	const keptId = (await t.query(keep.get, {}))?.keptId;
	forgetCalls();

	await vi.advanceTimersByTimeAsync(3 * DAY - HOUR);
	await processSoon(root);
	expect(sent("sendMessage")).toEqual([]);
	await vi.advanceTimersByTimeAsync(HOUR);
	await processSoon(root);
	await vi.advanceTimersByTimeAsync(DAY);
	await processSoon(root);

	expect(sent("sendMessage")).toHaveLength(1);
	const [{ params }] = sent("sendMessage");
	expect(params).toMatchObject({
		chat_id: String(STRANGER_CHAT),
		reply_markup: {
			inline_keyboard: [
				[
					{
						text: "Open Xolace",
						url: `${SITE_URL}/telegram/open/kept/${keptId}`,
					},
				],
			],
		},
	});
	expect(JSON.stringify(params)).not.toContain("funeral");
	expect(pushes).toEqual([]);
});

it("isn't tried again once they turn gentle reminders off", async () => {
	const user = await keptOne();
	await user.t.mutation(remind.choose, { on: true, sessionId: user.sessionId });
	forgetCalls();
	failNext("sendMessage", {
		description: "Too Many Requests: retry after 60",
		error_code: 429,
		parameters: { retry_after: 60 },
	});
	await vi.advanceTimersByTimeAsync(3 * DAY);
	await processSoon(user.root);
	expect(sent("sendMessage")).toHaveLength(1);

	await setNotifications(user, { gentleReturn: false });
	await vi.advanceTimersByTimeAsync(HOUR);
	await processSoon(user.root);
	expect(sent("sendMessage")).toHaveLength(1);
	const reminders = await user.root.run((ctx) =>
		ctx.db
			.query("outreach")
			.filter((q) => q.eq(q.field("intent"), "kept_question"))
			.collect()
	);
	expect(reminders).toMatchObject([
		{ outcome: "suppressed", suppressedReason: "toggle_off" },
	]);
});
