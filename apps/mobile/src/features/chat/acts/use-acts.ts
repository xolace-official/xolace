import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { toast } from "@/components/shared/toast";
import { useConnected } from "@/lib/connection/use-connection";
import { NEEDS_CONNECTION } from "@/lib/connection/use-needs-connection";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import { COPY } from "../copy";
import type { TimelineItem } from "../item-text";
import type { ChatRow } from "../list/list-model";
import { dropRead, keepRead, readPointsNow } from "../outbox/unsent";
import { type Act, canDo } from "./acts";
import { useStates } from "./use-states";

/** `seen`: how far they have read in the open chat, not what it has loaded. A row has `readThrough`. */
type ActedOn = Pick<ChatRow, "id" | "readThrough"> & {
	seen?: TimelineItem["itemId"];
};

/**
 * What someone does with a chat, from its row or from inside it. `connected`: the server can do
 * its part now. While it can't, nothing is handed to Convex, which would do it whenever the phone
 * is back, with nothing here to say so. `saved`: nobody is signed in yet (`saved/`).
 */
export function useActs(saved = false) {
	const mine = useChatGeneration();
	const connected = useConnected() && !saved;
	const { archive, mute, unarchive } = useStates();
	// Not at once: reading it again needs `readThrough`, which only the server's answer has.
	const markUnread = useMutation(api.chat.reads.markUnread);

	const ask = (
		what: Exclude<Act, "read" | "unmark">,
		{ id, readThrough, seen }: ActedOn,
		by: string
	) => {
		const chat = { clerkUserId: by, conversationId: id };
		switch (what) {
			case "archive":
				return archive({
					...chat,
					seenItemId: seen ?? readThrough?.itemId ?? null,
				});
			case "unarchive":
				return unarchive(chat);
			case "unmute":
				return mute({ ...chat, duration: null });
			case "unread":
				return markUnread(chat);
			default:
				return mute({ ...chat, duration: what });
		}
	};

	const act = async (on: ActedOn, what: Act) => {
		const { id, readThrough } = on;
		const by = ownerOf(mine);
		if (!by) {
			return;
		}
		if (!canDo(what, connected)) {
			toast(NEEDS_CONNECTION);
			return;
		}
		if (what === "read" || what === "unmark") {
			// As opening it does, so the same goes for what the other person is told.
			if (readThrough) {
				keepRead(mine, {
					...readThrough,
					conversationId: id,
					queued: !connected,
				});
			}
			return;
		}
		if (what === "unread") {
			// What they read here no longer hides it.
			const read = readPointsNow().get(id);
			if (read) {
				dropRead(mine, read);
			}
		}
		try {
			await ask(what, on, by);
		} catch {
			toast(COPY.settings.failed.title, {
				description: COPY.settings.failed.body,
				variant: "danger",
			});
		}
	};
	return { act, connected };
}
