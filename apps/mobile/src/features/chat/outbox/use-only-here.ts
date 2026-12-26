import { hasVisibleText } from "@xolace/backend/shared";
import { canSendAgain } from "../thread/refusal";
import { useDrafts, useOutboxMessages } from "./unsent";

/** What of their chats is nowhere but on this phone, so a sign-out deletes it for good. */
export function useOnlyHere() {
	const messages = [...useOutboxMessages().values()];
	const drafts = [...useDrafts().values()];
	const unsent = messages.filter(
		({ refusal }) => !refusal || canSendAgain(refusal)
	).length;
	return {
		/** A message that won't be sent, or one they are still writing. */
		otherWords:
			messages.length > unsent ||
			drafts.some(({ edits, own }) =>
				[own, ...Object.values(edits)].some(hasVisibleText)
			),
		/** How many messages could still be sent. */
		unsent,
	};
}
