export const COPY = {
	composer: {
		field: "Message",
		send: "Send",
		sendFailed: "Couldn't send that. Try again.",
	},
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
	holding: {
		body: "Your chats and announcements open here soon, in a chat we've rebuilt. Nothing to do: we'll let you know.",
		help: "Get help now",
		title: "Chat is moving in",
	},
	loading: "Loading",
	someone: "Someone",
	you: (text: string) => `You: ${text}`,
} as const;
