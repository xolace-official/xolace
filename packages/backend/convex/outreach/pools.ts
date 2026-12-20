import { Workpool } from "@convex-dev/workpool";
import { components } from "../_generated/api";

const PUSH_PARALLELISM = 10;

/** Telegram allows about 30 sends a second per bot; stay well under it. */
const TELEGRAM_PARALLELISM = 5;

/**
 * Each email send looks its address up in Clerk first: few at once, so a
 * large send stays well under Clerk's Backend API rate limit.
 */
const EMAIL_PARALLELISM = 3;

export const outreachPushPool = new Workpool(components.outreachPush, {
	maxParallelism: PUSH_PARALLELISM,
});

export const outreachTelegramPool = new Workpool(components.outreachTelegram, {
	maxParallelism: TELEGRAM_PARALLELISM,
});

export const outreachEmailPool = new Workpool(components.outreachEmail, {
	maxParallelism: EMAIL_PARALLELISM,
});

export const telegramInboundPool = new Workpool(components.telegramInbound, {
	maxParallelism: 1,
	retryActionsByDefault: true,
});
