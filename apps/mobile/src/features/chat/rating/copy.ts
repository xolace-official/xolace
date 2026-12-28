/** Rating the Xolacer of a chat (§8.7). */
export const RATING = {
	cancel: "Cancel",
	cant: "You can't rate this chat now",
	close: "Close",
	failed: {
		body: "Check your connection and try again.",
		title: "Couldn't send your rating",
	},
	notNow: "Not now",
	privacy:
		"Only you and Xolace see your score. You can change it from the chat's menu.",
	send: "Send rating",
	sent: "Rating sent",
	stars: {
		label: "Your rating",
		none: "Not rated yet",
		of: (stars: number) => `${stars} out of 5`,
	},
	title: (name: string) => `How was talking with ${name}?`,
	update: "Update rating",
	updated: "Rating updated",
} as const;
