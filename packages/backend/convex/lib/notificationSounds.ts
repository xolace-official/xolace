import type { ChatNotificationType, ChatPushType } from "./chatNotifications";

/**
 * Bundled into the binary by the `expo-notifications` config plugin, which is
 * the only way a custom sound reaches either platform. Each filename keeps its
 * extension because that is what both sides want: iOS names the bundled file
 * exactly, and Android's `SoundResolver` strips to the basename to find
 * `res/raw/<name>`.
 *
 * Basenames become Android resource names, so they must stay lowercase and
 * carry no dot beyond the extension — `nudge.tight.wav` would fail the build.
 */
export const REACH_SOUND = "reach.wav";
export const MESSAGE_SOUND = "message.wav";
export const NUDGE_SOUND = "nudge.wav";

/**
 * On Android a sound is a property of the *channel*, not the payload, and it is
 * **immutable once the channel exists on a device**. Re-running channel
 * creation with a different sound changes nothing for anyone who already has
 * the app. Replacing a sound means a new id, which also discards whatever
 * volume, importance, or vibration tuning the user had applied to the old one.
 * Treat each id and its sound as one frozen pair.
 */
export const REACH_CHANNEL_ID = "chat_reach";
export const MESSAGE_CHANNEL_ID = "chat_message";

export const NUDGE_CHANNEL_ID = "nudge";

/**
 * The original channel, kept exactly as it was. Nothing targets it any more,
 * but it stays created: it is the landing spot for any notification that
 * arrives without a channel of its own, and deleting a channel is a one-way
 * door Android remembers.
 */
export const DEFAULT_CHANNEL_ID = "default";

export interface AndroidChannel {
	id: string;
	/** Shown to the user in Android system settings. */
	name: string;
	sound: string;
}

/**
 * Every channel that carries one of our sounds, so the client creates exactly
 * the set the server sends to. A channel the server names but the client never
 * created falls back to the stock sound without erroring.
 */
export const SOUND_CHANNELS: AndroidChannel[] = [
	{ id: REACH_CHANNEL_ID, name: "Requests and accepts", sound: REACH_SOUND },
	{ id: MESSAGE_CHANNEL_ID, name: "Messages", sound: MESSAGE_SOUND },
	{ id: NUDGE_CHANNEL_ID, name: "Reflections", sound: NUDGE_SOUND },
];

export interface NotificationSound {
	channelId: string;
	sound: string;
}

export const NUDGE_NOTIFICATION_SOUND: NotificationSound = {
	channelId: NUDGE_CHANNEL_ID,
	sound: NUDGE_SOUND,
};

export function chatNotificationSound(
	type: ChatNotificationType | ChatPushType
): NotificationSound {
	switch (type) {
		case "chat_request":
		case "chat_accepted":
			return { channelId: REACH_CHANNEL_ID, sound: REACH_SOUND };
		case "chat_message":
		case "chat_declined":
		case "chat_expired":
		case "chat_announcement":
		case "chat_picked_back_up":
		case "xolace_message":
			return { channelId: MESSAGE_CHANNEL_ID, sound: MESSAGE_SOUND };
		default:
			return type satisfies never;
	}
}
