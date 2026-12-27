import { hasVisibleText } from "@xolace/backend/shared";
import { canSendAgain } from "../thread/refusal";
import { type Draft, unsentWords } from "./drafts";
import { useDrafts, useOutboxMessages } from "./unsent";

/** Words of theirs that the server doesn't have. */
const hasNewWords = (draft: Draft): boolean =>
	hasVisibleText(unsentWords(draft)) ||
	Object.keys(draft.sentEdits ?? {}).length > 0;

/** What of their chats is nowhere but on this phone, so a sign-out deletes it for good. */
export function useOnlyHere() {
	const messages = [...useOutboxMessages().values()];
	const drafts = [...useDrafts().values()];
	const unsent = messages.filter(
		({ refusal }) => !refusal || canSendAgain(refusal)
	).length;
	return {
		/** A message that won't be sent, or one they are still writing. */
		otherWords: messages.length > unsent || drafts.some(hasNewWords),
		/** How many messages could still be sent. */
		unsent,
	};
}
