import { useOutbox } from "../outbox/use-outbox";
import { useReadPoints } from "../outbox/use-read-points";
import { useReopen } from "../saved/place";
import { useCatchUp } from "./use-catch-up";

/** What goes on whatever screen is open: the copy of the chats catches up, and what waits is sent. */
export function ChatCacheHost() {
	useCatchUp();
	useOutbox();
	useReadPoints();
	useReopen();
	return null;
}
