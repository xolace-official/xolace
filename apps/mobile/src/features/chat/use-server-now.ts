import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { useQueryNow } from "@/lib/convex/use-query-now";
import { learnServerTime, serverTime } from "./server-clock";

/**
 * The server's time to the last `stepMs`, for a screen that counts by it: asked for as it opens,
 * and this phone's own until then. No answer about a chat may carry the time: it would tell of a
 * message that is held, by changing.
 */
export function useServerNow(stepMs: number): number {
	const clock = useMutation(api.pieces.make.clock);
	const [ahead, setAhead] = useState(() => serverTime(0));
	// biome-ignore lint/plugin/no-unreasoned-effect: asks the server (Convex) for its time once, as the screen opens.
	useEffect(() => {
		const askedAt = Date.now();
		clock({})
			.then((server) => {
				learnServerTime(server, askedAt);
				setAhead(serverTime(0));
			})
			.catch(() => undefined);
	}, [clock]);
	return useQueryNow(stepMs) + ahead;
}
