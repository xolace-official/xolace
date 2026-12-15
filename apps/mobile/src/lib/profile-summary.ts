import { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";

export type ProfileSummary = NonNullable<
	FunctionReturnType<typeof api.profile.getSummary>
>;

export function useProfileSummary(): ProfileSummary | undefined {
	return useStableQuery(api.profile.getSummary, { now: useQueryNow(HOUR_MS) });
}
