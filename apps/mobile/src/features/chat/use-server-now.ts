import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { useQueryNow } from "@/lib/convex/use-query-now";
import { learnServerTime, serverTime } from "./server-clock";

/**
 * The server's time to the last `stepMs`, for a screen that counts by it: asked for as it opens
 * (once chat is on, where `live` says so), and this phone's own until then. No answer about a chat may carry the time: it would tell of a
 * message that is held, by changing.
 */
export function useServerNow(stepMs: number, live = true): number {
	const clock = useMutation(api.pieces.make.clock);
	const [ahead, setAhead] = useState(() => serverTime(0));
	// biome-ignore lint/plugin/no-unreasoned-effect: asks the server (Convex) for its time once, as the screen opens.
	useEffect(() => {
		if (!live) {
			return;
		}
		const askedAt = Date.now();
		clock({})
			.then((server) => {
				learnServerTime(server, askedAt);
				setAhead(serverTime(0));
			})
			.catch(() => undefined);
	}, [clock, live]);
	return useQueryNow(stepMs) + ahead;
}
