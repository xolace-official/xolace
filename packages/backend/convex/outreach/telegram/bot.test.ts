// @vitest-environment edge-runtime
/**
 * #765: bot setup, the drift check and whether Telegram counts as
 * configured. What can go wrong: re-running setup leaves the old secret
 * working or stores the secret itself; the drift check misses a misrouted
 * webhook or re-points the bot; a deployment with no bot calls Telegram.
 */
import { describe, expect, it, vi } from "vitest";
import { internal } from "../../_generated/api";
import { telegramConfigured } from "./bot";
import { sha256Hex } from "./botApi";
import {
	backend,
	configure,
	forgetCalls,
	messageUpdate,
	NOW,
	post,
	SECOND,
	sent,
	setWebhookInfo,
	stubTelegramEachTest,
	WEBHOOK_URL,
} from "./telegram.helpers";

stubTelegramEachTest();

const NOW_SECONDS = NOW / SECOND;

describe("configureBot", () => {
	it("points the webhook here and sets the bot's profile", async () => {
		const t = backend();
		const secret = await configure(t);

		expect(sent("setWebhook")[0]?.params).toEqual({
			allowed_updates: ["message", "callback_query", "my_chat_member"],
			drop_pending_updates: false,
			secret_token: secret,
			url: WEBHOOK_URL,
		});
		const [bot] = await t.run((ctx) => ctx.db.query("telegram_bot").take(5));
		expect(bot).toMatchObject({
			secretHash: await sha256Hex(secret),
		});
		expect(JSON.stringify(bot)).not.toContain(secret);
	});

	it("is idempotent and rotates the secret", async () => {
		const t = backend();
		const first = await configure(t);
		const second = await configure(t);

		expect(second).not.toBe(first);
		expect(
			await t.run((ctx) => ctx.db.query("telegram_bot").take(5))
		).toHaveLength(1);
		expect((await post(t, messageUpdate(), first)).status).toBe(401);
		expect((await post(t, messageUpdate(), second)).status).toBe(200);
	});
});

describe("drift check", () => {
	it("never re-points the webhook on a url mismatch or a recent error", async () => {
		const t = backend();
		await configure(t);
		forgetCalls();
		const errors = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);

		await t.action(internal.outreach.telegram.bot.checkWebhook, {});

		setWebhookInfo({
			pending_update_count: 0,
			url: "https://elsewhere.example/hook",
		});
		await t.action(internal.outreach.telegram.bot.checkWebhook, {});

		setWebhookInfo({
			last_error_date: NOW_SECONDS - 1,
			pending_update_count: 0,
			url: WEBHOOK_URL,
		});
		await t.action(internal.outreach.telegram.bot.checkWebhook, {});

		expect(sent("setWebhook")).toHaveLength(0);
		expect(sent("deleteWebhook")).toHaveLength(0);
		errors.mockRestore();
	});
});

describe("eligibility", () => {
	it("Telegram is configured only with a token and a set-up bot", async () => {
		const t = backend();
		expect(await t.run((ctx) => telegramConfigured(ctx))).toBe(false);
		await configure(t);
		expect(await t.run((ctx) => telegramConfigured(ctx))).toBe(true);
		Reflect.deleteProperty(process.env, "TELEGRAM_BOT_TOKEN");
		expect(await t.run((ctx) => telegramConfigured(ctx))).toBe(false);
	});
});
