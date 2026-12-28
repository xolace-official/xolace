import { useState } from "react";
import type { Filter } from "./list-model";

/**
 * Which chats the list shows, with `requests` of them waiting. `toRequests` is new each time they
 * come for the requests they sent, which are over all the chats.
 */
export function useFilter(requests: number, toRequests?: string) {
	const [filter, setFilter] = useState<Filter>("all");
	const [cameFor, setCameFor] = useState(toRequests);
	if (cameFor !== toRequests) {
		setCameFor(toRequests);
		setFilter("all");
	}
	if (filter === "requests" && requests === 0) {
		// The last one is answered or has lapsed: back to the chats, where one they accepted is.
		setFilter("all");
	}
	return [filter, setFilter] as const;
}
