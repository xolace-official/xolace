// @vitest-environment edge-runtime
/**
 * The reminder of a kept question, for someone Telegram reaches and push doesn't. Failure
 * modes: it never goes there; its button opens the app but not the question; the chat
 * says which question.
 */
import { expect, it, vi } from "vitest";
import { api } from "../../_generated/api";
import {
	cancelWelcome,
	seedMetadata,
	seedSession,
} from "../../test/fixtures.helpers";
import { asNewUser } from "../../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../../test/mocks.helpers";
import {
	backend,
	configure,
	DAY,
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

it("goes to a linked chat once, with a button to the question it doesn't name", async () => {
	vi.stubEnv("KEPT_QUESTIONS_ENABLED", "true");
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
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
			.unique();
		if (!prefs) {
			throw new Error("no preferences row");
		}
		await ctx.db.patch("preferences", prefs._id, {
			notifications: {
				...prefs.notifications,
				enabled: false,
				gentleReturn: true,
			},
		});
	});
	await t.mutation(keep.keep, { sessionId });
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
	vi.unstubAllEnvs();
});
