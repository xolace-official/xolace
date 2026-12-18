import { api } from "@xolace/backend/api";
import { useEffect, useState } from "react";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { useTimeLeft } from "@/lib/talk/use-time-left";

const HOUR_MS = 60 * 60 * 1000;

/**
 * The signed-in user's credits (#966): allotted, purchased, total, the next
 * refill and the talk minutes they buy. Undefined while loading, and again
 * once the refill passes, until the query answers for the new month, and
 * while `enabled` is false (the query is skipped).
 */
export function useCredits(enabled = true) {
	const [now, setNow] = useState(Date.now);
	const credits = useStableQuery(
		api.credits.balance.mine,
		enabled ? { now } : "skip"
	);
	const refilled = useTimeLeft(credits?.refillsAt ?? null, HOUR_MS) === 0;
	// biome-ignore lint/plugin/no-unreasoned-effect: once the refill time passes, bumps the query's `now` so Convex refetches the balance.
	useEffect(() => {
		if (!refilled) {
			return;
		}
		const id = setTimeout(() => setNow(Date.now()), 0);
		return () => clearTimeout(id);
	}, [refilled]);
	return refilled ? undefined : credits;
}
