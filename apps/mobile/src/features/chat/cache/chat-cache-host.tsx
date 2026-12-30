import { useOutbox } from "../outbox/use-outbox";
import { useReadPoints } from "../outbox/use-read-points";
import { usePreviewCredential } from "../push/use-preview-credential";
import { useReplies } from "../push/use-replies";
import { useReopen } from "../saved/place";
import { useCatchUp } from "./use-catch-up";

/**
 * What goes on whatever screen is open: the copy of the chats catches up, what waits is sent,
 * replies from notifications included, and the push code can ask for a message.
 */
export function ChatCacheHost() {
	useCatchUp();
	useOutbox();
	useReadPoints();
	useReopen();
	usePreviewCredential();
	useReplies();
	return null;
}
