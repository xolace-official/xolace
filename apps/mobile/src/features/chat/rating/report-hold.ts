/**
 * The chats whose rating sheet waits because of a report: while one is on its way, for it can block
 * them too, and then there is nothing to ask. And, where they closed the report sheet first, until
 * they next come to the chat: it would cover the toast that says what became of it.
 */
const held = new Map<string, "sending" | "told">();
const open = new Set<string>();

export const isHeld = (chat: string) => held.has(chat);

export const reportGoes = (chat: string) => {
	held.set(chat, "sending");
};

export const reportAnswered = (chat: string, inToast: boolean) => {
	if (inToast && open.has(chat)) {
		held.set(chat, "told");
	} else {
		held.delete(chat);
	}
};

/** They are in the chat, until what it returns is called. */
export function comesTo(chat: string): () => void {
	open.add(chat);
	return () => {
		open.delete(chat);
		if (held.get(chat) === "told") {
			held.delete(chat);
		}
	};
}
