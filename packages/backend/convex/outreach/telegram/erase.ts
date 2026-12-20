import { type Infer, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	type ActionCtx,
	internalAction,
	internalMutation,
	type MutationCtx,
} from "../../_generated/server";
import {
	botApi,
	FORBIDDEN,
	SECOND_MS,
	TelegramApiError,
	TOO_MANY_REQUESTS,
} from "./botApi";
import { collapse, openCheckInsOf, retire } from "./checkIn";
import { DELETABLE_FOR_MS, isLive } from "./lifecycle";
import { sendLines } from "./lines";

const MAX_ERASED_CHATS = 200;

/** Telegram's limit on ids per `deleteMessages` call. */
const DELETE_BATCH = 100;
const TRANSIENT_ATTEMPTS = 3;
const TRANSIENT_BACKOFF_MS = 2 * SECOND_MS;
const SERVER_ERROR = 500;

const chatValidator = v.object({
	chatId: v.string(),
	messageIds: v.array(v.string()),
	note: v.boolean(),
});
type Chat = Infer<typeof chatValidator>;

function cleared(
	identity: Doc<"channel_identities">,
	accountDeleted: boolean
): Partial<Doc<"channel_identities">> {
	const history = {
		awaitingReflection: undefined,
		historyClearedAt: Date.now(),
		pendingBurst: undefined,
		recentTurns: undefined,
		sentMessages: undefined,
	};
	return accountDeleted && isLive(identity)
		? {
				...history,
				revokedAt: Date.now(),
				revokedReason: "account_deleted",
				status: "revoked",
			}
		: history;
}

export async function eraseTelegramChats(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	{ accountDeleted }: { accountDeleted: boolean }
): Promise<void> {
	const cutoff = Date.now() - DELETABLE_FOR_MS;
	const chats: Chat[] = [];
	const identities = await ctx.db
		.query("channel_identities")
		.withIndex("by_profile_channel", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId).eq("channel", "telegram")
		)
		.take(MAX_ERASED_CHATS);
	if (identities.length === MAX_ERASED_CHATS) {
		console.error(`[erasure] reached its ${MAX_ERASED_CHATS}-chat limit`);
	}
	const movedAway = await ctx.db
		.query("channel_moved_messages")
		.withIndex("by_profile_channel", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId).eq("channel", "telegram")
		)
		.take(MAX_ERASED_CHATS);
	for (const moved of movedAway) {
		const messageIds = moved.sentMessages
			.filter((m) => m.at > cutoff)
			.map((m) => m.id);
		if (messageIds.length > 0) {
			chats.push({ chatId: moved.externalId, messageIds, note: false });
		}
		await ctx.db.delete("channel_moved_messages", moved._id);
	}
	for (const identity of identities) {
		const chatId = identity.externalId;
		const messageIds = (identity.sentMessages ?? [])
			.filter((m) => m.at > cutoff)
			.map((m) => m.id);
		const deleting = new Set(messageIds);
		const open = await openCheckInsOf(ctx, chatId);
		const isDeleted = (d: Doc<"outreach_deliveries">) =>
			d.providerMessageId !== undefined && deleting.has(d.providerMessageId);
		await retire(ctx, open.filter(isDeleted));
		await collapse(
			ctx,
			open.filter((d) => !isDeleted(d))
		);
		const note = accountDeleted && isLive(identity);
		await ctx.db.patch(
			"channel_identities",
			identity._id,
			cleared(identity, accountDeleted)
		);
		if (messageIds.length > 0 || note) {
			chats.push({ chatId, messageIds, note });
		}
	}
	if (chats.length > 0) {
		await ctx.scheduler.runAfter(
			0,
			internal.outreach.telegram.erase.eraseChats,
			{
				chats,
			}
		);
	}
}

const INBOUND_BATCH = 100;

export async function handOverChat(
	ctx: MutationCtx,
	identity: Doc<"channel_identities">,
	movedAt: number
): Promise<void> {
	const sentMessages = (identity.sentMessages ?? []).filter(
		(m) => m.at > movedAt - DELETABLE_FOR_MS
	);
	if (sentMessages.length > 0) {
		const id = await ctx.db.insert("channel_moved_messages", {
			channel: identity.channel,
			emotionalProfileId: identity.emotionalProfileId,
			externalId: identity.externalId,
			movedAt,
			sentMessages,
		});
		await ctx.scheduler.runAfter(
			DELETABLE_FOR_MS,
			internal.outreach.telegram.erase.dropMovedMessages,
			{ id }
		);
	}
	await ctx.db.patch("channel_identities", identity._id, {
		lastCrisisAt: undefined,
		lastInboundAt: undefined,
		sentMessages: undefined,
	});
	await ctx.scheduler.runAfter(
		0,
		internal.outreach.telegram.erase.dropInboundBefore,
		{ before: movedAt, chatId: identity.externalId }
	);
}

export const dropMovedMessages = internalMutation({
	args: { id: v.id("channel_moved_messages") },
	handler: async (ctx, { id }) => {
		if (await ctx.db.get("channel_moved_messages", id)) {
			await ctx.db.delete("channel_moved_messages", id);
		}
		return null;
	},
	returns: v.null(),
});

export const dropInboundBefore = internalMutation({
	args: {
		after: v.optional(v.number()),
		before: v.number(),
		chatId: v.string(),
	},
	handler: async (ctx, { after, before, chatId }) => {
		const events = await ctx.db
			.query("inbound_events")
			.withIndex("by_channel_external", (q) =>
				q
					.eq("channel", "telegram")
					.eq("externalId", chatId)
					.gt("_creationTime", after ?? 0)
					.lt("_creationTime", before)
			)
			.take(INBOUND_BATCH);
		for (const event of events) {
			if (event.status !== "received") {
				await ctx.db.delete("inbound_events", event._id);
			}
		}
		const last = events.at(-1);
		if (events.length === INBOUND_BATCH && last) {
			await ctx.scheduler.runAfter(
				0,
				internal.outreach.telegram.erase.dropInboundBefore,
				{ after: last._creationTime, before, chatId }
			);
		}
		return null;
	},
	returns: v.null(),
});

type Outcome =
	| "done"
	| "gone"
	/**
	 * Wait, then go on from `left`. `tries` is how many the failing batch has
	 * had, for a passing failure; a rate limit counts none.
	 */
	| { retryAfterMs: number; tries?: number };

const isTransient = (error: unknown) =>
	!(error instanceof TelegramApiError) ||
	error.errorCode === undefined ||
	error.errorCode >= SERVER_ERROR;

async function deleteFrom(
	chat: Chat,
	firstTries: number
): Promise<{
	left: string[];
	outcome: Outcome;
}> {
	let left = chat.messageIds;
	let tries = firstTries;
	while (left.length > 0) {
		const batch = left.slice(0, DELETE_BATCH);
		try {
			await botApi.deleteMessages({
				chat_id: chat.chatId,
				message_ids: batch.map(Number),
			});
		} catch (error) {
			if (error instanceof TelegramApiError) {
				if (error.errorCode === TOO_MANY_REQUESTS) {
					return {
						left,
						outcome: {
							retryAfterMs: (error.retryAfter ?? 1) * SECOND_MS,
							tries,
						},
					};
				}
				if (error.errorCode === FORBIDDEN) {
					return { left: [], outcome: "gone" };
				}
			}
			if (isTransient(error)) {
				if (tries < TRANSIENT_ATTEMPTS) {
					return {
						left,
						outcome: {
							retryAfterMs: TRANSIENT_BACKOFF_MS * tries,
							tries: tries + 1,
						},
					};
				}
				console.error(
					`Telegram deleteMessages gave up on ${batch.length} message(s) after ${TRANSIENT_ATTEMPTS} tries`,
					error
				);
			} else {
				// Too old or already gone: Telegram skips what it can't delete, so
				// anything else is logged and the next batch still goes.
				console.error("Telegram deleteMessages failed", error);
			}
		}
		left = left.slice(DELETE_BATCH);
		tries = 1;
	}
	return { left, outcome: "done" };
}

async function erase(
	ctx: ActionCtx,
	chats: readonly Chat[],
	attempt: number
): Promise<void> {
	for (const [index, chat] of chats.entries()) {
		const { left, outcome } = await deleteFrom(chat, index === 0 ? attempt : 1);
		if (typeof outcome === "object") {
			await ctx.scheduler.runAfter(
				outcome.retryAfterMs,
				internal.outreach.telegram.erase.eraseChats,
				{
					attempt: outcome.tries ?? 1,
					chats: [{ ...chat, messageIds: left }, ...chats.slice(index + 1)],
				}
			);
			return;
		}
		if (chat.note && outcome === "done") {
			await sendLines(ctx, [{ chatId: chat.chatId, kind: "account_deleted" }]);
		}
	}
}

export const eraseChats = internalAction({
	args: {
		attempt: v.optional(v.number()),
		chats: v.array(chatValidator),
	},
	handler: async (ctx, { attempt, chats }) => {
		await erase(ctx, chats, attempt ?? 1);
		return null;
	},
	returns: v.null(),
});
