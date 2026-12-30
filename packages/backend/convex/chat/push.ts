import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import {
	BADGE_PUSH,
	type ChatPushType,
	messageNotificationSuppressed,
} from "../lib/chatNotifications";
import { featurePushGate } from "../lib/notificationPrefs";
import { chatNotificationSound } from "../lib/notificationSounds";
import {
	chatV1DevicesOf,
	type Notification,
	sendPushToDevices,
} from "../lib/pushNotifications";
import { badgeOf } from "./badge";
import { type Membership, membershipOf, membersOf } from "./core/conversations";
import { messageById } from "./core/delivery";
import {
	forgetPushed,
	isMuted,
	isPushedRead,
	markPushed,
	stateFor,
} from "./core/unread";
import { chatLive } from "./live";
import { isBanned } from "./moderation/restrictions";
import { isWaiting } from "./moderation/returning";
import { composerOf, isOver } from "./policy";
import { type Previews, pushWords } from "./pushWords";

/**
 * Chat's pushes to builds with Chat v1 in them (`docs/plan/chat-v1.md` §7, ADR 0019). Builds from
 * before have `chatNotifications.ts`. A push is scheduled with what happened, and only says so if it
 * is still true as it goes out: everything is asked again then.
 */

type ProfileId = Id<"emotional_profiles">;
type Device = Doc<"push_devices">;

/** Someone a chat push may reach, and how much it may say. */
export interface Listener {
	devices: Device[];
	previews: Previews;
	profileId: ProfileId;
}

/** Null for someone chat isn't open to, who turned its notifications off, or has no phone for it. */
export async function listenerOf(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<Listener | null> {
	if (!chatLive()) {
		return null;
	}
	const devices = await chatV1DevicesOf(ctx, profileId);
	if (devices.length === 0) {
		return null;
	}
	const gate = await featurePushGate(ctx, profileId, null);
	if (
		!gate.open ||
		gate.notifications.chat === false ||
		(await isBanned(ctx, profileId)) ||
		(await isWaiting(ctx, profileId))
	) {
		return null;
	}
	return {
		devices,
		previews: gate.notifications.chatPreviews ?? "name_and_message",
		profileId,
	};
}

/** A number for the icon, and nothing to see or hear. */
const silent = (unread: number) =>
	// The component takes one without a title; only its type asks for it.
	({
		badge: unread,
		data: { type: BADGE_PUSH },
	}) as unknown as Notification;

/**
 * A message for a build that shows it itself (`canShowMessages`): which one, and no more. With a
 * title, body, channel or tag Android would show the push without running any code of ours. No
 * `collapseId`: Google keeps only four of those for a phone that is off. No number: Android counts what
 * it shows, and the app sets its own as it opens.
 */
const wordless = (data: Record<string, unknown>) =>
	({ data, priority: "high" }) as unknown as Notification;

/** Sends it, with the number for their icon but for `wordless`. `isQuiet`: only the number. How many phones it went to. */
export async function pushTo(
	ctx: MutationCtx,
	{ devices, previews, profileId }: Listener,
	{
		about,
		data,
		fields,
		isQuiet,
		once,
		type,
	}: {
		about?: string;
		data: Record<string, number | string | undefined>;
		fields?: Partial<Notification>;
		isQuiet?: boolean;
		/** Another push with the same takes this one's place on the phone. */
		once: string;
		type: ChatPushType;
	}
): Promise<number> {
	const unread = await badgeOf(ctx, profileId);
	const notification: Notification = isQuiet
		? silent(unread)
		: {
				...pushWords(type, previews, about),
				...chatNotificationSound(type),
				...fields,
				badge: unread,
				collapseId: once,
				data: { ...data, type },
				priority: "high",
				tag: once,
			};
	const showsItself = type === "chat_message" && !isQuiet;
	const sent = await sendPushToDevices(
		ctx,
		devices,
		// An iPhone shows nothing of a push without words.
		({ canShowMessages, platform }) =>
			showsItself && canShowMessages && platform === "android"
				? wordless({ ...data, type })
				: notification
	);
	for (const { _id } of sent) {
		await ctx.db.patch("push_devices", _id, { badge: unread });
	}
	return sent.length;
}

/** A message was released. */
export const message = internalMutation({
	args: { itemId: v.id("chat_items") },
	handler: async (ctx, { itemId }) => {
		const item = await messageById(ctx, itemId);
		if (item?.state !== "released" || item.deletedAt || item.hidden) {
			return null;
		}
		const members = await membersOf(ctx, item.conversationId);
		const author = members.find(
			({ profileId }) => profileId === item.authorProfileId
		);
		for (const { profileId } of members) {
			if (author && profileId !== author.profileId) {
				await pushMessage(ctx, item, { name: author.nameShown, profileId });
			}
		}
		return null;
	},
	returns: v.null(),
});

async function pushMessage(
	ctx: MutationCtx,
	{ _id: itemId, conversationId, ordinal = 0 }: Doc<"chat_items">,
	{ name, profileId }: { name: string; profileId: ProfileId }
): Promise<void> {
	const membership = await openTo(ctx, conversationId, profileId);
	const state = await stateFor(ctx, conversationId, profileId);
	if (!(membership && state) || state.readOrdinal >= ordinal) {
		return;
	}
	const listener = await listenerOf(ctx, profileId);
	if (!listener) {
		return;
	}
	const now = Date.now();
	const isQuiet =
		isMuted(state, now) ||
		messageNotificationSuppressed(state.lastPushedAt, now);
	const { state: composer } = await composerOf(ctx, membership, now);
	const sent = await pushTo(ctx, listener, {
		about: name,
		data: { conversationId, itemId, ordinal },
		fields: {
			categoryId: composer === "can_send" ? "chat_reply" : "chat_message",
			mutableContent: true,
		},
		isQuiet,
		once: itemId,
		type: "chat_message",
	});
	if (sent > 0 && !isQuiet) {
		await markPushed(ctx, state, now, itemId);
	}
}

/** Null once it ended, was locked, or isn't theirs: nothing there is news to them any more. */
export async function openTo(
	ctx: QueryCtx,
	conversationId: Id<"chat_conversations">,
	profileId: ProfileId
): Promise<Membership | null> {
	const membership = await membershipOf(ctx, conversationId, profileId);
	return membership &&
		!(membership.conversation.lock || (await isOver(ctx, membership)))
		? membership
		: null;
}

/**
 * Once they have read what last sounded here, the next message may sound though it was a moment
 * ago. Not with two phones or more: which one they read on nobody says, and the other would sound
 * for every message of a chat they are in.
 */
export async function maySoundAgain(
	ctx: MutationCtx,
	conversationId: Id<"chat_conversations">,
	profileId: ProfileId,
	throughItemId: Id<"chat_items">
): Promise<void> {
	const state = await stateFor(ctx, conversationId, profileId);
	if (
		state &&
		messageNotificationSuppressed(state.lastPushedAt, Date.now()) &&
		(await isPushedRead(ctx, state, throughItemId)) &&
		(await chatV1DevicesOf(ctx, profileId)).length < 2
	) {
		await forgetPushed(ctx, state);
	}
}

/** How long what someone reads gathers before their other phones hear of it. */
const BADGE_AFTER_MS = 10_000;

/**
 * They read something, so the number on their other phones is too high. Which phone they read it on
 * nobody says: all get the same number. Reading on moves it again and again, so one push waits at a
 * time, and says how it stands as it goes out.
 */
export async function tellOtherPhones(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<void> {
	const devices = await chatV1DevicesOf(ctx, profileId);
	const now = Date.now();
	if (
		devices.length < 2 ||
		devices.some(({ badgeDueAt = 0 }) => badgeDueAt > now)
	) {
		return;
	}
	for (const { _id } of devices) {
		await ctx.db.patch("push_devices", _id, {
			badgeDueAt: now + BADGE_AFTER_MS,
		});
	}
	await ctx.scheduler.runAfter(BADGE_AFTER_MS, internal.chat.push.badge, {
		profileId,
	});
}

export const badge = internalMutation({
	args: { profileId: v.id("emotional_profiles") },
	handler: async (ctx, { profileId }) => {
		const listener = await listenerOf(ctx, profileId);
		if (!listener) {
			return null;
		}
		const now = await badgeOf(ctx, profileId);
		const behind = listener.devices.filter((one) => one.badge !== now);
		for (const { _id } of await sendPushToDevices(ctx, behind, () =>
			silent(now)
		)) {
			await ctx.db.patch("push_devices", _id, { badge: now });
		}
		return null;
	},
	returns: v.null(),
});
