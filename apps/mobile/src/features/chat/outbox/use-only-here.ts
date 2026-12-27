import { hasVisibleText } from "@xolace/backend/shared";
import { cachedNow } from "../cache/chat-cache";
import { itemText } from "../item-text";
import { canSendAgain } from "../thread/refusal";
import type { Draft } from "./drafts";
import { useDrafts, useOutboxMessages } from "./unsent";

/** Words of theirs that the server doesn't have. A blocked message not changed yet it does. */
function hasNewWords(
	conversationId: string,
	{ edits, own, sentEdits = {} }: Draft
): boolean {
	const items = cachedNow().chats.get(conversationId)?.items ?? [];
	return (
		hasVisibleText(own) ||
		Object.keys(sentEdits).length > 0 ||
		Object.entries(edits).some(([itemId, text]) => {
			const blocked = items.find((item) => item.itemId === itemId);
			return (
				hasVisibleText(text) && !(blocked && itemText(blocked, "") === text)
			);
		})
	);
}

/** What of their chats is nowhere but on this phone, so a sign-out deletes it for good. */
export function useOnlyHere() {
	const messages = [...useOutboxMessages().values()];
	const drafts = [...useDrafts()];
	const unsent = messages.filter(
		({ refusal }) => !refusal || canSendAgain(refusal)
	).length;
	return {
		/** A message that won't be sent, or one they are still writing. */
		otherWords:
			messages.length > unsent ||
			drafts.some(([chat, draft]) => hasNewWords(chat, draft)),
		/** How many messages could still be sent. */
		unsent,
	};
}
