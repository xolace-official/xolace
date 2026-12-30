import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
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
 * each minute, so that one goes as it lapses; the last answer stays until then. `fresh`: the server
 * has answered since this screen opened. Until then a request that isn't in it may only be newer.
 * The screen's first question is its own, or Convex would give it the answer to an older one.
 */
export function useRequests(live: boolean | undefined) {
	const minute = useQueryNow(MINUTE_MS);
	const [first] = useState(() => ({ at: Date.now(), minute }));
	const now = useServerNow(MINUTE_MS, live === true);
	const answer = useQuery(
		api.xolacers.requests.requests,
		live ? { now: minute === first.minute ? first.at : minute } : "skip"
	);
	const [fresh, setFresh] = useState(false);
	if (answer && !fresh) {
		setFresh(true);
	}
	const mine = useChatGeneration();
	const [last, setLast] = useState(() =>
		kept?.mine === mine && ownerOf(mine) ? kept.answer : undefined
	);
	if (answer && answer !== last) {
		setLast(answer);
	} else if (live === false && last) {
		// Chat was taken from them. What waited then may not once they have it back.
		setLast(undefined);
	}
	// biome-ignore lint/plugin/no-unreasoned-effect: keeps Convex's answer for the screens that open after this one.
	useEffect(() => {
		if (answer) {
			kept = { answer, mine };
		}
	}, [answer, mine]);
	const known = answer ?? last;
	return live && known ? { ...known, fresh, now } : undefined;
}

export type Requests = NonNullable<ReturnType<typeof useRequests>>;
