import { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import { useServerNow } from "../use-server-now";

type Answer = FunctionReturnType<typeof api.xolacers.requests.requests>;

/**
 * The last answer on this phone, and whose. A screen that opens once Xolace can't be reached asks
 * for a minute that no answer came for, so Convex has nothing to give it.
 */
let kept: { answer: Answer; mine: number } | undefined;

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
	const mine = useChatGeneration();
	const [before] = useState(() =>
		kept?.mine === mine && ownerOf(mine) ? kept.answer : undefined
	);
	// biome-ignore lint/plugin/no-unreasoned-effect: keeps Convex's answer for the screens that open after this one.
	useEffect(() => {
		if (answer) {
			kept = { answer, mine };
		}
	}, [answer, mine]);
	const known = answer ?? before;
	return live && known ? { ...known, now } : undefined;
}

export type Requests = NonNullable<ReturnType<typeof useRequests>>;
