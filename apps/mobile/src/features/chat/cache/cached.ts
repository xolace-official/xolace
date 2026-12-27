import type { InboxRow, LiveRow, Thread } from "../chat-model";
import type { ServerItem } from "../item-text";

/** The newest items kept of each chat, and so the first page a thread asks for. */
export const WINDOW = 50;
/** How many chats are kept, the last opened first. */
const CHATS = 20;

/** One chat, as the server last gave it. */
export interface CachedChat {
	/** Newest first, in the order of the server's page. */
	items: ServerItem[];
	/** When it was last open on this phone. */
	openedAt: number;
	thread: Thread;
	/** `items` goes back to the start of the chat. */
	whole: boolean;
}

/** What is kept of one person's chats. */
export interface CachedChats {
	/** By conversation. A map, as a link can ask for any id, "constructor" included. */
	chats: ReadonlyMap<string, CachedChat>;
	/** Undefined until the server has given it once. */
	inbox?: InboxRow[];
}

/**
 * What may be kept of the server's answers. Not who has read what: either person may have turned
 * receipts off since, and an old answer would still say Read.
 */
export const keptRow = ({ archiving: _, ...row }: LiveRow): InboxRow => ({
	...row,
	lastItemRead: false,
});
export const keptThread = (thread: Thread): Thread => ({
	...thread,
	theirReadOrdinal: undefined,
});

/** The chats to keep of these: the last opened, and only those the inbox lists, once it is known. */
export function stillKept({ chats, inbox }: CachedChats): CachedChats {
	const listed = inbox && new Set<string>(inbox.map(idOf));
	const kept = [...chats]
		.filter(([id]) => listed?.has(id) ?? true)
		.sort(([, a], [, b]) => b.openedAt - a.openedAt)
		.slice(0, CHATS);
	return { chats: new Map(kept), inbox };
}

export const idOf = (chat: { conversationId: string }) => chat.conversationId;

/**
 * The copy is, or may be, older than this row of the live inbox. `revision` moves only for what
 * everyone in the chat sees. What becomes of the person's own message tells only them: the last
 * item shows it, and one still being checked when it was kept may have been blocked since. So may
 * their edit of one.
 */
export function isBehind(
	{ items, thread }: CachedChat,
	{ lastItem, revision }: InboxRow
): boolean {
	return (
		revision > thread.revision ||
		items.some(
			({ edit, state }) => state === "pending" || (edit && !edit.blocked)
		) ||
		(lastItem !== null &&
			!items.some(
				({ itemId, state }) =>
					itemId === lastItem.itemId && state === lastItem.state
			))
	);
}
