import { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";

export type KindlingWeek = FunctionReturnType<typeof api.paths.week.get>;

const OPEN: KindlingWeek = { status: "open" };

/**
 * A free user's week, and the server's time now, to count the days to the next
 * free kindling from. By the minute, as the week ends on one.
 *
 * Back from the background or offline, the last answer stands until the next
 * comes, so the time gone by since it arrived counts too. Only the time gone
 * by: the phone's own date may be wrong.
 */
export function useKindlingWeek(asks: boolean): {
	now: number;
	week: KindlingWeek | undefined;
} {
	const minute = useQueryNow(MINUTE_MS);
	const answer = useStableQuery(
		api.paths.week.get,
		asks ? { now: minute } : "skip"
	);
	const [arrived, setArrived] = useState({ answer, at: minute });
	if (arrived.answer !== answer) {
		setArrived({ answer, at: minute });
	}
	if (answer?.status !== "used") {
		return { now: minute, week: answer };
	}
	const now =
		answer.now + (arrived.answer === answer ? minute - arrived.at : 0);
	return { now, week: now >= answer.nextFreeAt ? OPEN : answer };
}
