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
