import type { TelegramUpdate } from "@gramio/types";
import { v } from "convex/values";
import { internal } from "../../_generated/api";
import { httpAction, internalMutation } from "../../_generated/server";
import { telegramInboundPool } from "../pools";
import { constantTimeEqual, SECRET_HEADER, sha256Hex } from "./botApi";

/**
 * No work happens before the 200: Telegram waits on it and resends
 * whatever it didn't get.
 */

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
	typeof value === "object" && value !== null;

const optional = (value: unknown, type: "number" | "string") =>
	value === undefined || typeof value === type;

const hasId = (value: unknown) =>
	isObject(value) && typeof value.id === "number";

const isChat = (value: unknown) =>
	hasId(value) && isObject(value) && typeof value.type === "string";

const isUser = (value: unknown) =>
	hasId(value) && isObject(value) && optional(value.username, "string");

const isMessage = (value: unknown) =>
	isObject(value) &&
	isChat(value.chat) &&
	optional(value.text, "string") &&
	optional(value.caption, "string") &&
	(value.from === undefined || isUser(value.from));

function wellFormed(update: Fields): boolean {
	if (update.message !== undefined && !isMessage(update.message)) {
		return false;
	}
	const tap = update.callback_query;
	if (
		tap !== undefined &&
		!(
			isObject(tap) &&
			typeof tap.id === "string" &&
			isUser(tap.from) &&
			optional(tap.data, "string") &&
			(tap.message === undefined || isMessage(tap.message))
		)
	) {
		return false;
	}
	const member = update.my_chat_member;
	return (
		member === undefined ||
		(isObject(member) &&
			isChat(member.chat) &&
			isObject(member.new_chat_member) &&
			typeof member.new_chat_member.status === "string")
	);
}

export function asUpdate(value: unknown): TelegramUpdate | null {
	return isUpdate(value) ? value : null;
}

const isUpdate = (value: unknown): value is TelegramUpdate =>
	isObject(value) && typeof value.update_id === "number" && wellFormed(value);

export function strippedPayload(updateId: number) {
	return { update_id: updateId };
}

/** `/start <token>` (or `/start@bot <token>`): a deep link's payload. */
const START_WITH_TOKEN = /^\/start(?:@\w+)?\s+(\S+)/;

export async function redactLinkToken(
	update: TelegramUpdate
): Promise<{ linkTokenHash?: string; update: TelegramUpdate }> {
	const token = update.message?.text?.match(START_WITH_TOKEN)?.[1];
	if (!(update.message && token)) {
		return { update };
	}
	return {
		linkTokenHash: await sha256Hex(token),
		update: {
			...update,
			message: { ...update.message, entities: undefined, text: "/start" },
		},
	};
}

export function updateChatId(update: TelegramUpdate): string | undefined {
	const id =
		update.message?.chat.id ??
		update.callback_query?.message?.chat.id ??
		update.callback_query?.from.id ??
		update.my_chat_member?.chat.id;
	return id === undefined ? undefined : String(id);
}

export const telegramWebhook = httpAction(async (ctx, request) => {
	const expectedHash = await ctx.runQuery(
		internal.outreach.telegram.bot.webhookSecretHash,
		{}
	);
	const provided = request.headers.get(SECRET_HEADER);
	if (
		expectedHash === null ||
		!provided ||
		!constantTimeEqual(await sha256Hex(provided), expectedHash)
	) {
		return new Response("Unauthorized", { status: 401 });
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return new Response(null, { status: 200 });
	}
	const update = asUpdate(body);
	if (update) {
		const redacted = await redactLinkToken(update);
		await ctx.runMutation(internal.outreach.telegram.webhook.receive, {
			externalId: updateChatId(update),
			payload: redacted.update,
			updateId: update.update_id,
			...(redacted.linkTokenHash && {
				linkTokenHash: redacted.linkTokenHash,
			}),
		});
	}
	return new Response(null, { status: 200 });
});

export const receive = internalMutation({
	args: {
		externalId: v.optional(v.string()),
		linkTokenHash: v.optional(v.string()),
		payload: v.any(),
		updateId: v.number(),
	},
	handler: async (ctx, { externalId, linkTokenHash, payload, updateId }) => {
		const providerEventId = String(updateId);
		const existing = await ctx.db
			.query("inbound_events")
			.withIndex("by_channel_event", (q) =>
				q.eq("channel", "telegram").eq("providerEventId", providerEventId)
			)
			.first();
		if (existing) {
			return null;
		}
		const eventId = await ctx.db.insert("inbound_events", {
			channel: "telegram",
			externalId: externalId ?? "",
			...(externalId && linkTokenHash && { linkTokenHash }),
			payload: externalId ? payload : strippedPayload(updateId),
			providerEventId,
			receivedAt: Date.now(),
			status: externalId ? "received" : "ignored",
		});
		if (externalId) {
			const workId = await telegramInboundPool.enqueueAction(
				ctx,
				internal.outreach.telegram.inbound.processUpdate,
				{ eventId }
			);
			await ctx.db.patch("inbound_events", eventId, { workId });
		}
		return null;
	},
	returns: v.null(),
});
