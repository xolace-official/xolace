import { api } from "@xolace/backend/api";
import { useConvex } from "convex/react";
import { useEffect } from "react";
import type { InboxRow } from "../chat-model";
import { forgetChat, useChatsWrittenIn } from "../outbox/unsent";
import { idOf } from "./cached";
import { useChatGeneration } from "./chat-store";

/**
 * What they wrote in a chat goes from this phone once the server says it isn't theirs any more, or
 * a sign-out would warn of words they have nowhere to find. The inbox can't say so: one they
 * archived isn't in it either. So each that it doesn't list is watched by itself.
 */
export function useForgetGone(inbox: InboxRow[] | undefined) {
	const mine = useChatGeneration();
	const convex = useConvex();
	const written = useChatsWrittenIn();
	const listed = inbox && new Set<string>(inbox.map(idOf));
	// As one text, so that news of other chats doesn't ask again.
	const unlisted = listed
		? written
				.split(" ")
				.filter((id) => id && !listed.has(id))
				.join(" ")
		: "";
	// biome-ignore lint/plugin/no-unreasoned-effect: follows the server's answer about chats that no screen shows, and changes only what this phone keeps.
	useEffect(() => {
		if (!unlisted) {
			return;
		}
		const stops = unlisted.split(" ").map((conversationId) => {
			const watch = convex.watchQuery(api.chat.reads.thread, {
				conversationId,
			});
			const look = () => {
				if (isGone(watch)) {
					forgetChat(mine, conversationId);
				}
			};
			const stop = watch.onUpdate(look);
			look();
			return stop;
		});
		return () => {
			for (const stop of stops) {
				stop();
			}
		};
	}, [convex, mine, unlisted]);
}

/** Not while it is asked, nor when the server couldn't say, which it throws. */
function isGone(watch: { localQueryResult: () => unknown }): boolean {
	try {
		return watch.localQueryResult() === null;
	} catch {
		return false;
	}
}
