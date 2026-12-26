import { CHAT_MESSAGE_MAX_CHARS, ERROR_CODES } from "@xolace/backend/shared";

export const COPY = {
	blocked: {
		edit: "Edit",
		label: "This message wasn't sent",
		spoken: (reason: string) => `This message wasn't sent. ${reason}`,
	},
	/** Cards from Xolace, each for one person's eyes only. */
	card: {
		/** What a screen reader says as one arrives. Out loud, so never what it is about. */
		arrived: "Xolace added a card to this chat. Only you can see it.",
		cant: {
			call: "This phone can't make calls.",
			text: "This phone can't send texts.",
		},
		/** Never says what the seeker was shown. */
		guide: {
			steps: [
				"Stay with them and listen, before you try to fix anything.",
				"Ask plainly if they're safe right now.",
				"If they're in danger, ask them to call their local emergency number. Get help now, at the top of the chat, has people to call.",
			],
			title: "They may be in crisis",
		},
		private: "From Xolace. Only you can see this.",
		resources: {
			body: "What you wrote sounds heavy. If you might be in danger, reach someone now.",
			reach: { call: "Call", text: "Text" },
			title: "You don't have to carry this alone",
		},
	},
	composer: {
		cancelEdit: "Cancel edit",
		closed: "You can't send messages here.",
		editing: "Edit message",
		field: "Message",
		send: "Send",
	},
	/** In place of the title, or under the name, while Xolace can't be reached. */
	connecting: "Connecting…",
	day: { today: "Today", yesterday: "Yesterday" },
	/** Over the oldest message on this phone, while the server can't be asked for more. */
	earlier: "Connect to see earlier messages",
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
	header: {
		back: "Back",
		/** `unread` is what waits in their other chats. */
		backWith: (unread: string) => `Back. ${unread} in other chats`,
		typing: (name: string) => `${name}, typing`,
	},
	help: "Get help now",
	holding: {
		body: "Your chats and announcements open here soon, in a chat we've rebuilt. Nothing to do: we'll let you know.",
		title: "Chat is moving in",
	},
	loading: "Loading",
	/** Over the composer, while they read further up. */
	newMessages: (count: number) =>
		count === 1 ? "1 new message" : `${count} new messages`,
	notSent: {
		/** The whole of what a tap on "Not sent – tap to send" does, to a screen reader. */
		again: "Send again",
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
			expired: "tap to send",
			other: "tap to send",
		},
		spoken: (reason: string) => `Not sent. ${reason}`,
	},
	/** Under your own message until the other person has it. */
	onItsWay: { sending: "Sending", waiting: "Waiting to send" },
	/** The ticks, to a screen reader. */
	receipt: { read: "Read", sent: "Sent" },
	restrictedUntil: (when: string) => `You can't send messages until ${when}.`,
	/** On the message that Xolace can't be reached, as the app starts. */
	saved: {
		open: "Open your chats",
		openHint: "Opens the chats saved on this phone.",
	},
	settings: {
		failed: {
			body: "Check your connection and try again.",
			title: "Couldn't save that",
		},
	},
	someone: "Someone",
	/** A message as a screen reader says it. `name` is null for your own. */
	spoken: (name: string | null, text: string, time: string) =>
		`${name ?? "You"}: ${text}, ${time}`,
	/** The list's. */
	title: "Connect",
	typing: "typing…",
	typingBubble: (name: string) => `${name} is typing…`,
	/** What a screen reader says of a row in the list. */
	unread: {
		count: (count: number) =>
			count === 1 ? "1 unread message" : `${count} unread messages`,
		many: { count: "99+", spoken: "More than 99 unread messages" },
		marked: "Unread",
	},
	/** Under the name while the phone is offline. */
	waitingForNetwork: "Waiting for network…",
	you: (text: string) => `You: ${text}`,
} as const;
