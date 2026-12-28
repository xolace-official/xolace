import { api } from "@xolace/backend/api";
import { MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { useServerNow } from "../use-server-now";

/**
 * The requests to them as a Xolacer and from them, with the server's time, which says how long
 * each has left. Only once the server has answered, and never while chat is off. Asked for again
 * each minute, so that one goes as it lapses; the last answer stays until then.
 */
export function useRequests(live: boolean | undefined) {
	const minute = useQueryNow(MINUTE_MS);
	const now = useServerNow(MINUTE_MS, live === true);
	const answer = useStableQuery(
		api.xolacers.requests.requests,
		live ? { now: minute } : "skip"
	);
	return live && answer ? { ...answer, now } : undefined;
}

export type Requests = NonNullable<ReturnType<typeof useRequests>>;
