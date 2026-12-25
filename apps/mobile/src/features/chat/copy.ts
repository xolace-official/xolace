export const COPY = {
	composer: {
		field: "Message",
		send: "Send",
		sendFailed: "Couldn't send that. Try again.",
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
	someone: "Someone",
	/** A message as a screen reader says it. `name` is null for your own. */
	spoken: (name: string | null, text: string, time: string) =>
		`${name ?? "You"}: ${text}, ${time}`,
	you: (text: string) => `You: ${text}`,
} as const;
