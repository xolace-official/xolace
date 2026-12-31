import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import type { Act } from "../acts/acts";
import { useActs } from "../acts/use-acts";
import { useCachedInbox } from "../cache/chat-cache";
import {
	canBlockIn,
	isAnnouncements,
	isMuted,
	nameIn,
	stopsIn,
	type Thread,
} from "../chat-model";
import type { TimelineItem } from "../item-text";
import { useRises } from "../rating/use-rises";

/**
 * What they did with this chat in their own list, and what they can do now. `live`: the server
 * can be asked about it. `covered`: by the launch cover. `now` moves on, since a mute runs out by the phone's clock.
 */
export function useOwn(
	thread: Thread | null | undefined,
	{
		covered,
		live,
		now,
		saved,
		seen,
		sending,
	}: {
		covered: boolean;
		live: boolean;
		now: number;
		saved: boolean;
		seen: TimelineItem["itemId"] | undefined;
		/** Something they wrote is still on its way (`onItsWay`). */
		sending: boolean;
	}
) {
	// In no list of their own: there is nothing they can do with it.
	const id =
		thread && !isAnnouncements(thread) ? thread.conversationId : undefined;
	const { act, connected } = useActs(saved);
	const answer = useQuery(
		api.chat.states.get,
		live && id ? { conversationId: id } : "skip"
	);
	// The phone's own list, until then. It has no archived chat in it (`stillKept`).
	const row = useCachedInbox()?.find((kept) => kept.conversationId === id);
	const known = answer ?? (row && { archived: false, mute: row.mute });
	const { hold, rates } = useRises(thread, { covered, live, sending });
	return {
		act: async (what: Act) => {
			if (id) {
				await act(
					{ id, seen, xolacerProfileId: thread?.xolacerProfileId },
					what
				);
			}
		},
		connected,
		holdRating: hold,
		own: known && {
			archived: known.archived,
			canBlock: thread ? canBlockIn(thread) : false,
			muted: isMuted(known, new Date(now)),
			profile: thread?.xolacerProfileId !== undefined,
			rates,
			reports: thread ? nameIn(thread, "later") : undefined,
			stops: thread ? stopsIn(thread) : [],
		},
	};
}
