import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { useCachedInbox } from "../cache/chat-cache";
import type { Act } from "../list/acts";
import { type ChatRow, isMuted } from "../list/list-model";
import { useActs } from "../list/use-acts";

/**
 * What they did with this chat in their own list, and what they can do now. `live`: the server
 * can be asked about it. `now` moves on, since a mute runs out by the phone's clock.
 */
export function useOwn(
	id: ChatRow["id"] | undefined,
	{ live, now, saved }: { live: boolean; now: number; saved: boolean }
) {
	const { act, connected } = useActs(saved);
	const answer = useQuery(
		api.chat.states.get,
		live && id ? { conversationId: id } : "skip"
	);
	// The phone's own list, until then. It has no archived chat in it (`stillKept`).
	const row = useCachedInbox()?.find((kept) => kept.conversationId === id);
	const known = answer ?? (row && { archived: false, mute: row.mute });
	return {
		act: (what: Act) => {
			if (id) {
				act({ id }, what);
			}
		},
		connected,
		own: known && {
			archived: known.archived,
			muted: isMuted(known, new Date(now)),
		},
	};
}
