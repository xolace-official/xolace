import type { Infer } from "convex/values";
import {
	type ChatNotificationContent,
	type ChatPushType,
	chatNotificationContent,
} from "../lib/chatNotifications";
import type { chatPreviewsValidator } from "../lib/validators";

/**
 * What a push says to a build with Chat v1 in it, by their Message previews. It passes through
 * Expo, Apple and Google, so it never holds what a camper wrote. An announcement is everyone's.
 */

export type Previews = Infer<typeof chatPreviewsValidator>;

/** An answer that names nobody says the same whatever they chose. */
const NO_NAME: Partial<Record<ChatPushType, string>> = {
	chat_accepted: "Your request was accepted, your conversation is open",
	chat_announcement: "Posted a new announcement",
	chat_message: "You have a new message",
	chat_picked_back_up: "Your chat was picked back up",
	chat_request: "Someone wants to talk, accept when you have space",
};

const XOLACE = "Xolace";
const MOST_OF_AN_ANNOUNCEMENT = 150;
const SPACES = /\s+/g;

/** Its title, or else how it starts. */
export function announcementLine(title: string | undefined, text: string) {
	const said = (title ?? text).replace(SPACES, " ").trim();
	const letters = [...said];
	return letters.length > MOST_OF_AN_ANNOUNCEMENT
		? `${letters
				.slice(0, MOST_OF_AN_ANNOUNCEMENT - 1)
				.join("")
				.trimEnd()}…`
		: said;
}

/** `about`: who it is from, or for an announcement what it says. */
export function pushWords(
	type: ChatPushType,
	previews: Previews,
	about?: string
): ChatNotificationContent {
	const nameless = NO_NAME[type];
	if (previews === "none" && nameless) {
		return { body: nameless, title: XOLACE };
	}
	if (type === "chat_announcement") {
		return { body: about ?? "", title: XOLACE };
	}
	return type === "chat_picked_back_up"
		? { body: "Picked your chat back up", title: about ?? XOLACE }
		: chatNotificationContent(type, about);
}
