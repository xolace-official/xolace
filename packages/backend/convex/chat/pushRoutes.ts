import { ConvexError, type Infer, type ObjectType, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	type ActionCtx,
	httpAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { brokeAt } from "../lib/brokeAt";
import { rateLimiter } from "../lib/rateLimits";
import { ERROR_CODES } from "../lib/shared";
import { json } from "../lib/webCaller";
import { preferencesRow } from "../preferences/row";
import { memberAvatar } from "../xolacers/read";
import { badgeOf } from "./badge";
import {
	conversationIdIn,
	itemIdIn,
	membershipOf,
	membersOf,
} from "./core/conversations";
import { messageById } from "./core/delivery";
import { originalFor } from "./core/quotes";
import { messageSentAs, textOf } from "./core/timeline";
import { CLIENT_ID_MAX_CHARS } from "./limits";
import { chatNotFound, isOpenTo, requireChatFor } from "./live";
import { sendAs, wasSentAs } from "./messages";
import { wasGivenHelp } from "./moderation/crisis";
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
 * Anything but a 200 with `preview`: show what the push itself says. On Android it says nothing
 * (`canShowMessages`), so there it is "Xolace", "You have a new message".
 *
 * **`/chat/push/reply`** `{ conversationId, clientId, text, itemId? }`. `clientId` is a new UUID
 * for each reply, the same when that one is asked again. `itemId` is the notification's: the chat
 * is read up to there, once the reply is `sent`:
 * - 200 `{ result: "sent", badge? }`: it was delivered. The chat shows what became of it since.
 *   `badge` is the number for the app's icon now that the chat is read up to `itemId`;
 * - 200 `{ result: "checking" }`: we have it, and the check before delivery is still at it. Ask
 *   again with the same `clientId` to hear how that went: it is never sent twice;
 * - 200 `{ result: "refused", code }`: `blocked` by the check, `cant_send` in this chat, or
 *   `not_now`, when chat isn't open to them or something broke;
 * - 400 `{ result: "refused", code: "invalid" }`: no such message could be sent.
 *
 * `sent` and `blocked` may carry `openChat: true`: because of this reply, something is in the chat
 * for whoever wrote it, and them alone. Asked again it is there again. An answer takes up to about 4
 * seconds, and what comes to the chat later is told only to whoever asks again: after `sent` or
 * `blocked` a phone doesn't, so it may never hear of it.
 *
 * **What the phone says.** `sent`: nothing, but with `openChat` a quiet notification on this phone,
 * "Xolace", "There's something for you in your chat.", which opens the chat. With `blocked` only the
 * one that says it wasn't sent, since that leads there too.
 *
 * `blocked` always means not sent: it says so, and the chat shows the message we have. So does
 * `refused` with any other code, also one that build doesn't know, **as the answer to its first
 * ask**: it says so, and hands `clientId` and `text` to the app, whose own send says why.
 *
 * Once we may have it, after `checking` or an answer that never came or made no sense, only `sent`
 * and `blocked` say how it went. Anything else is **unknown**, as a 401, a 429 or `not_now` is: the
 * phone never says that it wasn't sent. Once it has stopped asking it says, quietly and once, "Xolace",
 * "We couldn't confirm your message was sent. Open the chat to check." (the owner, 29 December 2026),
 * and takes that back if the reply turns out to be sent. It hands `clientId` and `text` to the app all
 * the same, whose own send is never a second one under that `clientId`. We do our part: how a reply we have
 * got on is told before the limit on replies and whether chat is open are asked.
 */

export const PUSH_PREVIEW_PATH = "/chat/push/preview";
export const PUSH_REPLY_PATH = "/chat/push/reply";

const DEVICE = "Device ";
/** In bytes: several times what the longest message takes. */
const MOST_BODY = 256 * 1024;
const LONE_SURROGATE = /\p{Surrogate}/u;

/** The check mostly decides within 1.5 s, and a phone gives us only a few. */
const WAIT_MS = 3000;
const LOOK_EVERY_MS = 250;
/** Longer, once it is decided, for what follows from it. */
const WAIT_MORE_MS = 1000;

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
	openChat?: true;
	retryAfter?: number;
}

const STATUS: Partial<Record<Code, number>> = {
	invalid: 400,
	rate_limited: 429,
	unauthorized: 401,
};
const OK = 200;

const refuse = ({ code, openChat, retryAfter }: Refusal) =>
	json(
		{
			code,
			openChat,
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

const replyFields = {
	clientId: v.string(),
	conversationId: v.string(),
	text: v.string(),
};
type Reply = ObjectType<typeof replyFields>;

/** The reply of theirs that we have already, if it is one. */
async function taken(
	ctx: QueryCtx,
	authorProfileId: Id<"emotional_profiles">,
	{ clientId, conversationId: asked, text }: Reply
): Promise<Id<"chat_items"> | undefined> {
	const conversationId = conversationIdIn(ctx, asked);
	const sent =
		conversationId &&
		(await messageSentAs(ctx, { authorProfileId, clientId, conversationId }));
	return sent && wasSentAs(sent, text) ? sent._id : undefined;
}

const enteredValidator = v.union(
	v.object({ replyId: v.optional(v.id("chat_items")) }),
	v.object({
		code: v.union(v.literal("rate_limited"), v.literal("unauthorized")),
		retryAfter: v.optional(v.number()),
	})
);

/**
 * Whether this phone may ask, counted against it. Returned, not thrown, so the count stays. With a
 * `reply` we have already it gives that one, which has a count of its own, so that nothing which
 * would stop a new one makes a phone call it unsent.
 */
export const enter = internalMutation({
	args: {
		hash: v.string(),
		limit: limitValidator,
		reply: v.optional(v.object(replyFields)),
	},
	handler: async (
		ctx,
		{ hash, limit, reply: asked }
	): Promise<Infer<typeof enteredValidator>> => {
		const phone = await phoneWith(ctx, hash);
		if (!phone) {
			return { code: "unauthorized" as const };
		}
		const replyId = asked && (await taken(ctx, phone.profile._id, asked));
		const { ok, retryAfter } = await rateLimiter.limit(
			ctx,
			replyId ? "chatPushReplyAgain" : limit,
			{ key: phone.device._id }
		);
		return ok ? { replyId } : { code: "rate_limited" as const, retryAfter };
	},
	returns: enteredValidator,
});

/** The hash of the credential it shows, if it shows one. */
async function hashIn(request: Request): Promise<string | null> {
	const header = request.headers.get("Authorization") ?? "";
	const credential = header.slice(DEVICE.length);
	return header.startsWith(DEVICE) && CREDENTIAL.test(credential)
		? await hashOf(credential)
		: null;
}

/**
 * Its body, or null where that is too big. It reads no further than that: Convex sets no limit of
 * its own, and the reply route reads it before it knows who asks.
 */
async function bodyOf({ body }: Request): Promise<string | null> {
	const reader = body?.getReader();
	const decoder = new TextDecoder();
	let bytes = 0;
	let text = "";
	for (;;) {
		const piece = await reader?.read();
		if (!piece || piece.done) {
			return text + decoder.decode();
		}
		bytes += piece.value.byteLength;
		if (bytes > MOST_BODY) {
			await reader?.cancel();
			return null;
		}
		text += decoder.decode(piece.value, { stream: true });
	}
}

/** The texts in its body by name, and nothing of what isn't one. */
async function textsIn(
	request: Request
): Promise<Partial<Record<string, string>>> {
	const body = await bodyOf(request);
	if (body === null) {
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
	args: { hash: v.string(), itemId: v.string(), now: v.number() },
	handler: async (
		ctx,
		{ hash, itemId: asked, now }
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
		const composer = await composerOf(ctx, membership, now);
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
		const hash = await hashIn(request);
		if (!hash) {
			return refuse({ code: "unauthorized" });
		}
		const entered = await ctx.runMutation(internal.chat.pushRoutes.enter, {
			hash,
			limit: "chatPushPreview",
		});
		if ("code" in entered) {
			return refuse(entered);
		}
		const { itemId } = await textsIn(request);
		if (itemId !== undefined) {
			return json(
				await ctx.runQuery(internal.chat.pushRoutes.previewOf, {
					hash,
					itemId,
					now: Date.now(),
				}),
				OK
			);
		}
	} catch {
		noteFailure();
	}
	return json(FALLBACK, OK);
});

async function sendReply(
	ctx: MutationCtx,
	{
		clientId,
		conversationId: asked,
		hash,
		text,
	}: ObjectType<typeof replyFields> & { hash: string }
): Promise<Id<"chat_items"> | null> {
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
}

/** Sends it as the app would. Refuses by throwing, as `sendAs` does, and else tells no more (`brokeAt`). */
export const reply = internalMutation({
	args: { ...replyFields, hash: v.string() },
	handler: async (ctx, args) => {
		try {
			return await sendReply(ctx, args);
		} catch (error) {
			if (error instanceof ConvexError) {
				throw error;
			}
			console.error(`[chat push] a reply broke: ${brokeAt(error)}`);
		}
		throw new Error("A reply broke");
	},
	returns: v.union(v.null(), v.id("chat_items")),
});

/** Where the reply stands, and `openChat`, once it is known (`undefined` until then). */
export const outcomeAt = internalQuery({
	args: { itemId: v.id("chat_items"), now: v.number() },
	handler: async (ctx, { itemId, now }) => {
		const item = await messageById(ctx, itemId);
		return item
			? { openChat: await wasGivenHelp(ctx, item, now), state: item.state }
			: { openChat: false, state: null };
	},
	returns: v.object({
		openChat: v.optional(v.boolean()),
		state: v.union(v.null(), itemStateValidator),
	}),
});

/**
 * They had read what they replied to. How long ago the phone doesn't say, so it is a `queued` read.
 * Gives the number for their icon after it.
 */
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
			return await badgeOf(ctx, membership.member.profileId);
		}
		return null;
	},
	returns: v.union(v.null(), v.number()),
});

interface Replied {
	/** What it was a reply to, by the phone. */
	itemId?: string;
	replyId: Id<"chat_items">;
}

/** What the check decided, once it has, or `pending`. */
async function decisionOn(ctx: ActionCtx, itemId: Id<"chat_items">) {
	const look = () =>
		ctx.runQuery(internal.chat.pushRoutes.outcomeAt, {
			itemId,
			now: Date.now(),
		});
	const until = Date.now() + WAIT_MS;
	let at = await look();
	while (
		at.state === "pending"
			? Date.now() < until
			: at.openChat === undefined && Date.now() < until + WAIT_MORE_MS
	) {
		await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));
		at = await look();
	}
	return at;
}

/** How the reply we have got on, and the chat read once it is with the other person. */
async function outcomeOf(
	ctx: ActionCtx,
	{ itemId, replyId }: Replied
): Promise<Response> {
	let outcome = json({ result: "checking" }, OK);
	try {
		const { openChat: given, state } = await decisionOn(ctx, replyId);
		const openChat = given || undefined;
		if (state === "released") {
			outcome = json({ openChat, result: "sent" }, OK);
			if (itemId !== undefined) {
				const badge = await ctx.runMutation(internal.chat.pushRoutes.replied, {
					itemId,
					replyId,
				});
				outcome = json(
					{ badge: badge ?? undefined, openChat, result: "sent" },
					OK
				);
			}
		} else if (state !== "pending") {
			outcome = refuse({ code: "blocked", openChat });
		}
	} catch {
		noteFailure();
	}
	return outcome;
}

/** The reply in its body, if one could be sent as it is. */
function replyIn({
	clientId,
	conversationId,
	text,
}: Partial<Record<string, string>>): Reply | undefined {
	return clientId &&
		clientId.length <= CLIENT_ID_MAX_CHARS &&
		conversationId &&
		text
		? { clientId, conversationId, text }
		: undefined;
}

export const pushReply = httpAction(async (ctx, request) => {
	let sent: Replied;
	try {
		const hash = await hashIn(request);
		if (!hash) {
			return refuse({ code: "unauthorized" });
		}
		const texts = await textsIn(request);
		const asked = replyIn(texts);
		const entered = await ctx.runMutation(internal.chat.pushRoutes.enter, {
			hash,
			limit: "chatPushReply",
			reply: asked,
		});
		if ("code" in entered) {
			return refuse(entered);
		}
		if (!asked) {
			return refuse({ code: "invalid" });
		}
		const replyId =
			entered.replyId ??
			(await ctx.runMutation(internal.chat.pushRoutes.reply, {
				...asked,
				hash,
			}));
		if (!replyId) {
			return refuse({ code: "unauthorized" });
		}
		sent = { itemId: texts.itemId, replyId };
	} catch (error) {
		return refuse(refusalIn(error));
	}
	return await outcomeOf(ctx, sent);
});
