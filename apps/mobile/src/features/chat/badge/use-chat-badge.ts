import { api } from "@xolace/backend/api";
import { useQueries, useQuery } from "convex/react";
import { useUnreadBadge } from "@/lib/stream-chat/use-unread-badge";
import { CHAT_V1_MOUNTED } from "../mounted";

// useQueries hands back a refusal as an Error instead of throwing it: this runs outside
// every screen, and the server refuses for a moment while someone signs out.
const BADGE = { badge: { args: {}, query: api.chat.reads.badge } };
const NONE = {};

/**
 * How many messages wait, for the app icon and Connect's tab. One chat's number, never both
 * added up: Chat v1's where this build mounts it and it is live, else the Stream chat's.
 * None for someone Xolace took chat from. Null while it isn't known, which leaves what already shows.
 */
export function useChatBadge(): number | null {
	const stream = useUnreadBadge();
	const status = useQuery(api.chat.reads.status, CHAT_V1_MOUNTED ? {} : "skip");
	const live = CHAT_V1_MOUNTED && status?.live === true;
	const badge: unknown = useQueries(live ? BADGE : NONE).badge;
	if (live && status.banned) {
		return 0;
	}
	if (live) {
		return badge === undefined || badge instanceof Error
			? null
			: (badge as { unread: number }).unread;
	}
	return CHAT_V1_MOUNTED && !status ? null : stream;
}
