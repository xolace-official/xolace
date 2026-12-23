"use client";

import { api } from "@xolace/backend/api";
import { useConvexAuth, useQuery } from "convex/react";
import { useState } from "react";
import { useHourNow } from "@/features/shell/use-hour-now";
import { weekStart } from "./review-model";

/**
 * The strip above the queue, and Overview's count. The last answer stays while
 * a new hour's loads, so neither blinks. `now` is what "overdue" goes by.
 */
export function useKitWorkload() {
	const { isAuthenticated } = useConvexAuth();
	const now = useHourNow();
	const result = useQuery(
		api.admin.kits.workload,
		isAuthenticated ? { now, since: weekStart(now) } : "skip"
	);
	const [last, setLast] = useState(result);
	if (result !== undefined && result !== last) {
		setLast(result);
	}
	return { now, workload: isAuthenticated ? (result ?? last) : undefined };
}
