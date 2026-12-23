"use client";

import { api } from "@xolace/backend/api";
import { useConvexAuth, useQuery } from "convex/react";
import { useRef } from "react";
import { useHourNow } from "@/features/shell/use-hour-now";

/**
 * `admin.makeSettings.get`, skipped until Convex has the Clerk token (see
 * LibraryProvider). Each hour the query's `now` moves, and Convex answers a
 * new arg with `undefined` until it loads: the last answer is kept meanwhile,
 * so the Make alerts don't blink to "All clear".
 */
export function useMakeSettings() {
	const { isAuthenticated } = useConvexAuth();
	const now = useHourNow();
	const result = useQuery(
		api.admin.makeSettings.get,
		isAuthenticated ? { now } : "skip"
	);
	const last = useRef(result);
	if (result !== undefined || !isAuthenticated) {
		last.current = result;
	}
	return last.current;
}
