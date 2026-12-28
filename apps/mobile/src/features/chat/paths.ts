/**
 * Where chat's screens lead. An offline cold start has its own, in the only group that is open then
 * (`saved/`).
 */
const SIGNED_IN = {
	help: "/crisis-resources",
	thread: "/chat/[conversationId]",
} as const;
const SAVED = {
	help: "/need-help",
	thread: "/saved-chats/[conversationId]",
} as const;

export const pathsIn = (saved: boolean) => (saved ? SAVED : SIGNED_IN);

/** The rating sheet of a chat, over whatever they are on. `by`: it rose by itself, unasked. */
export const ratingHref = (conversationId: string, by?: "itself") =>
	({
		params: { conversationId, ...(by && { by }) },
		pathname: "/chat/rate/[conversationId]",
	}) as const;

/** Connect, with the requests they sent in sight. A new number each time, so that it moves there again. */
export const requestsHref = () =>
	({
		params: { requests: String(Date.now()) },
		pathname: "/connect",
	}) as const;
