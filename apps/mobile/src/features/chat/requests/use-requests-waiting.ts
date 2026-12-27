import { api } from "@xolace/backend/api";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { serverTime } from "../server-clock";
import { type RequestRow, requestsWaiting } from "./requests-model";

/**
 * The requests to them as a Xolacer, once the server has answered, and none while chat is off.
 * `minute` asks again each minute, so that one goes as it lapses; the last answer stays until then.
 */
export function useRequestsWaiting(
	live: boolean | undefined,
	minute: number
): RequestRow[] | undefined {
	const answer = useStableQuery(
		api.xolacers.requests.requests,
		live ? { now: minute } : "skip"
	);
	return live && answer
		? requestsWaiting(answer.incoming, serverTime(minute))
		: undefined;
}
