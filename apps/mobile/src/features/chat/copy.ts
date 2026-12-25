import { CHAT_MESSAGE_MAX_CHARS, ERROR_CODES } from "@xolace/backend/shared";

export const COPY = {
	blocked: {
		edit: "Edit",
		label: "This message wasn't sent",
		spoken: (reason: string) => `This message wasn't sent. ${reason}`,
	},
	composer: {
		closed: "You can't send messages here.",
		field: "Message",
		send: "Send",
	},
	day: { today: "Today", yesterday: "Yesterday" },
	empty: {
		body: "When a Xolacer accepts your request, your chat with them opens here.",
		title: "No chats yet",
	},
	event: {
		accepted: (name: string) => `${name} accepted the request`,
		youAccepted: "You accepted the request",
	},
	gone: {
		body: "It may have been closed, or it isn't yours to open.",
		title: "This chat isn't here",
	},
	header: { back: "Back" },
	help: "Get help now",
	holding: {
		body: "Your chats and announcements open here soon, in a chat we've rebuilt. Nothing to do: we'll let you know.",
		title: "Chat is moving in",
	},
	loading: "Loading",
	notSent: {
		copied: "Copied",
		copy: "Copy",
		delete: "Delete",
		label: "Not sent",
		reasons: {
			[ERROR_CODES.chatBanned]: "Chat is no longer available on your account.",
			// The same as ended: it never says that someone blocked.
			[ERROR_CODES.chatBlocked]: "This chat has ended.",
			[ERROR_CODES.chatEnded]: "This chat has ended.",
			[ERROR_CODES.chatLocked]: "Xolace has stopped messages in this chat.",
			[ERROR_CODES.chatNotLive]: "Chat isn't available right now.",
			[ERROR_CODES.chatReadOnly]: "You can read here, but not write.",
			[ERROR_CODES.chatResting]: "This chat is resting.",
			[ERROR_CODES.chatRestricted]: "You can't send messages right now.",
			[ERROR_CODES.chatTooLong]: `It's longer than ${CHAT_MESSAGE_MAX_CHARS.toLocaleString()} characters.`,
			other: "Something went wrong.",
			[ERROR_CODES.rateLimited]: "You sent messages too fast.",
		},
		spoken: (reason: string) => `Not sent. ${reason}`,
	},
	/** Under your own message until the other person has it. */
	onItsWay: { sending: "Sending", waiting: "Waiting to send" },
	restrictedUntil: (when: string) => `You can't send messages until ${when}.`,
	someone: "Someone",
	/** A message as a screen reader says it. `name` is null for your own. */
	spoken: (name: string | null, text: string, time: string) =>
		`${name ?? "You"}: ${text}, ${time}`,
	you: (text: string) => `You: ${text}`,
} as const;
