import { useState } from "react";
import type { Filter } from "./list-model";

/** Which chats the list shows, with `requests` of them waiting. */
export function useFilter(requests: number) {
	const [filter, setFilter] = useState<Filter>("all");
	if (filter === "requests" && requests === 0) {
		// The last one is answered or has lapsed: back to the chats, where one they accepted is.
		setFilter("all");
	}
	return [filter, setFilter] as const;
}
