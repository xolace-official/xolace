import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	type ActionCtx,
	httpAction,
	internalMutation,
	internalQuery,
} from "../_generated/server";
import { serverNow } from "../lib/queryClock";
import { rateLimiter } from "../lib/rateLimits";
import { ERROR_CODES } from "../lib/shared";
import { json } from "../lib/webCaller";
import { preferencesRow } from "../preferences/row";
import { memberAvatar } from "../xolacers/read";
import {
	conversationIdIn,
	itemIdIn,
	membershipOf,
	membersOf,
} from "./core/conversations";
import { messageById } from "./core/delivery";
import { originalFor } from "./core/quotes";
import { textOf } from "./core/timeline";
import { CLIENT_ID_MAX_CHARS } from "./limits";
import { chatNotFound, isOpenTo, requireChatFor } from "./live";
import { sendAs } from "./messages";
import { composerOf, STOPPED } from "./policy";
import { CREDENTIAL, hashOf, phoneWith } from "./previewCredential";
import { openTo } from "./push";
import { readThrough } from "./reads";
import { itemStateValidator } from "./validators";
import { startOf } from "./view";

/**
 * What a phone's push code asks while the app is closed (ADR 0020): the words of a chat
 * notification, and to send a reply written on one. **Store builds that never update call both, so
 * they only ever gain**: no field, code or status here changes its meaning or goes away.
 *
 * Both are a `POST` with `Authorization: Device <credential>` and a JSON body, at the `url` that
 * `notifications.issuePreviewCredential` gave with the credential. Fields we don't know are
 * ignored. Every answer is JSON with a `result`, and is never cached. To both:
 * - 401 `{ result: "refused", code: "unauthorized" }`: the credential is missing, malformed or dead.
 *   The phone deletes the one it used, if it still has that one, and the app asks for another;
 * - 429 `{ result: "refused", code: "rate_limited", retryAfter }`, in whole milliseconds.
 *
 * **`/chat/push/preview`** `{ itemId }`, from the push's `data`:
 * - 200 `{ result: "preview", conversationId, canReply, senderName?, avatarUrl?, text? }`: what
 *   their Message previews let it show. `canReply`: whether to offer Reply;
 * - 200 `{ result: "fallback" }`: there is nothing to show them, and never why.
 *
 * Anything but a 200 with `preview`: show what the push itself says.
 *
 * **`/chat/push/reply`** `{ conversationId, clientId, text, itemId? }`. `clientId` is a new UUID
 * for each reply, the same when that one is asked again. `itemId` is the notification's: the chat
 * is read up to there, once the reply is `sent`:
 * - 200 `{ result: "sent" }`: the other person has it;
 * - 200 `{ result: "checking" }`: we have it, and the check before delivery is still at it. Ask
 *   again with the same `clientId` to hear how that went: it is never sent twice;
 * - 200 `{ result: "refused", code }`: `blocked` by the check, `cant_send` in this chat, or
 *   `not_now`, when chat isn't open to them or something broke;
 * - 400 `{ result: "refused", code: "invalid" }`: no such message could be sent.
 *
 * `refused` with any code, also one that build doesn't know, and any other answer, is not sent: the
 * phone says so, and hands `clientId` and `text` to the app, whose own send says why.
 */

export const PUSH_PREVIEW_PATH = "/chat/push/preview";
export const PUSH_REPLY_PATH = "/chat/push/reply";

const DEVICE = "Device ";
/** Several times what the longest message takes. */
const MOST_BODY = 256 * 1024;
const LONE_SURROGATE = /\p{Surrogate}/u;

/** The check mostly decides within 1.5 s, and a phone gives us only a few. */
const WAIT_MS = 3000;
const LOOK_EVERY_MS = 250;

const SOMETHING_NEW = "Sent you something new";
const FALLBACK = { result: "fallback" } as const;

type Code =
	| "blocked"
	| "cant_send"
	| "invalid"
	| "not_now"
	| "rate_limited"
	| "unauthorized";
interface Refusal {
	code: Code;
	retryAfter?: number;
}

const STATUS: Partial<Record<Code, number>> = {
	invalid: 400,
	rate_limited: 429,
	unauthorized: 401,
};
const OK = 200;

const refuse = ({ code, retryAfter }: Refusal) =>
	json(
		{
			code,
			result: "refused",
			// The limiter counts in fractions, and native code may read a whole number.
			retryAfter: retryAfter && Math.ceil(retryAfter),
		},
		STATUS[code] ?? OK
	);

/** `send`'s codes that say what was sent is no message. The composer's own are `cant_send`. */
const INVALID: ReadonlySet<unknown> = new Set([
	ERROR_CODES.chatEmpty,
	ERROR_CODES.chatIdempotencyConflict,
	ERROR_CODES.chatTooLong,
]);

/** Why `send` refused. */
function refusalIn(error: unknown): Refusal {
	const { code, retryAfter } = (
		error instanceof ConvexError ? error.data : {}
	) as { code?: string; retryAfter?: number };
	if (code === ERROR_CODES.rateLimited) {
		return { code: "rate_limited", retryAfter };
	}
	if (INVALID.has(code)) {
		return { code: "invalid" };
	}
	if (code === ERROR_CODES.chatNotFound || (code && code in STOPPED)) {
		return { code: "cant_send" };
	}
	if (code !== ERROR_CODES.chatNotLive) {
		noteFailure();
	}
	return { code: "not_now" };
}

/** Only that something did: an error can hold what they wrote. */
const noteFailure = () => console.error("[chat push] something failed");

const limitValidator = v.union(
	v.literal("chatPushPreview"),
	v.literal("chatPushReply")
);

/** Whether this phone may ask, counted against it. Returned, not thrown, so the count stays. */
export const enter = internalMutation({
	args: { hash: v.string(), limit: limitValidator },
	handler: async (ctx, { hash, limit }) => {
		const phone = await phoneWith(ctx, hash);
		if (!phone) {
			return { code: "unauthorized" as const };
		}
		const { ok, retryAfter } = await rateLimiter.limit(ctx, limit, {
			key: phone.device._id,
		});
		return ok ? null : { code: "rate_limited" as const, retryAfter };
	},
	returns: v.union(
		v.null(),
		v.object({
			code: v.union(v.literal("rate_limited"), v.literal("unauthorized")),
			retryAfter: v.optional(v.number()),
		})
	),
});

/** The hash of the credential it shows, or the answer to one that may not ask. */
async function phoneIn(
	ctx: ActionCtx,
	request: Request,
	limit: Infer<typeof limitValidator>
): Promise<{ hash: string } | { refusal: Response }> {
	const header = request.headers.get("Authorization") ?? "";
	const credential = header.slice(DEVICE.length);
	if (!(header.startsWith(DEVICE) && CREDENTIAL.test(credential))) {
		return { refusal: refuse({ code: "unauthorized" }) };
	}
	const hash = await hashOf(credential);
	const refused: Refusal | null = await ctx.runMutation(
		internal.chat.pushRoutes.enter,
		{ hash, limit }
	);
	return refused ? { refusal: refuse(refused) } : { hash };
}

/** The texts in its body by name, and nothing of what isn't one. */
async function textsIn(
	request: Request
): Promise<Partial<Record<string, string>>> {
	const body = await request.text();
	if (body.length > MOST_BODY) {
		return {};
	}
	try {
		return Object.fromEntries(
			Object.entries(JSON.parse(body)).filter(
				(entry): entry is [string, string] =>
					typeof entry[1] === "string" && !LONE_SURROGATE.test(entry[1])
			)
		);
	} catch {
		return {};
	}
}

const previewValidator = v.object({
	avatarUrl: v.optional(v.string()),
	canReply: v.boolean(),
	conversationId: v.id("chat_conversations"),
	result: v.literal("preview"),
	senderName: v.optional(v.string()),
	text: v.optional(v.string()),
});

/** A query, so that it can't change anything the sender could see. */
export const previewOf = internalQuery({
	args: { hash: v.string(), itemId: v.string() },
	handler: async (
		ctx,
		{ hash, itemId: asked }
	): Promise<Infer<typeof previewValidator> | typeof FALLBACK> => {
		const phone = await phoneWith(ctx, hash);
		const itemId = itemIdIn(ctx, asked);
		if (!(phone && itemId && (await isOpenTo(ctx, phone)))) {
			return FALLBACK;
		}
		const viewerId = phone.profile._id;
		const item = await messageById(ctx, itemId);
		const membership =
			item && (await openTo(ctx, item.conversationId, viewerId));
		if (
			!(membership && (await originalFor(ctx, membership, itemId))) ||
			item.authorProfileId === viewerId
		) {
			return FALLBACK;
		}
		const { conversationId } = item;
		const sender = (await membersOf(ctx, conversationId)).find(
			({ profileId }) => profileId === item.authorProfileId
		);
		if (!sender) {
			return FALLBACK;
		}
		const previews =
			(await preferencesRow(ctx, viewerId))?.notifications.chatPreviews ??
			"name_and_message";
		const composer = await composerOf(ctx, membership, serverNow());
		return {
			canReply: composer.state === "can_send",
			conversationId,
			result: "preview",
			...(previews !== "none" && {
				avatarUrl: await memberAvatar(ctx, sender),
				senderName: sender.nameShown,
			}),
			...(previews === "name_and_message" && {
				text: startOf(textOf(item)) || SOMETHING_NEW,
			}),
		};
	},
	returns: v.union(
		v.object({ result: v.literal(FALLBACK.result) }),
		previewValidator
	),
});

export const pushPreview = httpAction(async (ctx, request) => {
	try {
		const phone = await phoneIn(ctx, request, "chatPushPreview");
		if ("refusal" in phone) {
			return phone.refusal;
		}
		const { itemId } = await textsIn(request);
		if (itemId !== undefined) {
			const { hash } = phone;
			return json(
				await ctx.runQuery(internal.chat.pushRoutes.previewOf, {
					hash,
					itemId,
				}),
				OK
			);
		}
	} catch {
		noteFailure();
	}
	return json(FALLBACK, OK);
});

/** Sends it as the app would. Refuses by throwing, as `sendAs` does. */
export const reply = internalMutation({
	args: {
		clientId: v.string(),
		conversationId: v.string(),
		hash: v.string(),
		text: v.string(),
	},
	handler: async (ctx, { clientId, conversationId: asked, hash, text }) => {
		const phone = await phoneWith(ctx, hash);
		if (!phone) {
			return null;
		}
		await requireChatFor(ctx, phone);
		const conversationId = conversationIdIn(ctx, asked);
		const membership =
			conversationId &&
			(await membershipOf(ctx, conversationId, phone.profile._id));
		if (!membership) {
			throw chatNotFound();
		}
		return (await sendAs(ctx, membership, { clientId, text })).itemId;
	},
	returns: v.union(v.null(), v.id("chat_items")),
});

export const stateOf = internalQuery({
	args: { itemId: v.id("chat_items") },
	handler: async (ctx, { itemId }) =>
		(await messageById(ctx, itemId))?.state ?? null,
	returns: v.union(v.null(), itemStateValidator),
});

/** They had read what they replied to. How long ago the phone doesn't say, so it is a `queued` read. */
export const replied = internalMutation({
	args: { itemId: v.string(), replyId: v.id("chat_items") },
	handler: async (ctx, { itemId, replyId }) => {
		const throughItemId = itemIdIn(ctx, itemId);
		const sent = await messageById(ctx, replyId);
		const membership =
			sent?.authorProfileId &&
			(await membershipOf(ctx, sent.conversationId, sent.authorProfileId));
		if (membership && throughItemId) {
			await readThrough(ctx, membership, { queued: true, throughItemId });
		}
		return null;
	},
	returns: v.null(),
});

interface Replied {
	/** What it was a reply to, by the phone. */
	itemId?: string;
	replyId: Id<"chat_items">;
}

/** What the check decided, once it has, or `pending`. */
async function decisionOn(ctx: ActionCtx, itemId: Id<"chat_items">) {
	const look = () => ctx.runQuery(internal.chat.pushRoutes.stateOf, { itemId });
	const until = Date.now() + WAIT_MS;
	let state = await look();
	while (state === "pending" && Date.now() < until) {
		await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));
		state = await look();
	}
	return state;
}

/** How the reply we have got on, and the chat read once it is with the other person. */
async function outcomeOf(
	ctx: ActionCtx,
	{ itemId, replyId }: Replied
): Promise<Response> {
	let outcome = json({ result: "checking" }, OK);
	try {
		const state = await decisionOn(ctx, replyId);
		if (state === "released") {
			outcome = json({ result: "sent" }, OK);
			if (itemId !== undefined) {
				await ctx.runMutation(internal.chat.pushRoutes.replied, {
					itemId,
					replyId,
				});
			}
		} else if (state !== "pending") {
			outcome = refuse({ code: "blocked" });
		}
	} catch {
		noteFailure();
	}
	return outcome;
}

export const pushReply = httpAction(async (ctx, request) => {
	let sent: Replied;
	try {
		const phone = await phoneIn(ctx, request, "chatPushReply");
		if ("refusal" in phone) {
			return phone.refusal;
		}
		const { clientId, conversationId, itemId, text } = await textsIn(request);
		if (
			!(clientId && conversationId && text) ||
			clientId.length > CLIENT_ID_MAX_CHARS
		) {
			return refuse({ code: "invalid" });
		}
		const replyId = await ctx.runMutation(internal.chat.pushRoutes.reply, {
			clientId,
			conversationId,
			hash: phone.hash,
			text,
		});
		if (!replyId) {
			return refuse({ code: "unauthorized" });
		}
		sent = { itemId, replyId };
	} catch (error) {
		return refuse(refusalIn(error));
	}
	return await outcomeOf(ctx, sent);
});
