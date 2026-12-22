import { api } from "@xolace/backend/api";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";

/** Whether a kit link may open now; the last answer stands while the next hour's loads. */
export const useKitLinksOpen = (): boolean =>
	useStableQuery(api.kits.share.linksOpen, { now: useQueryNow(HOUR_MS) }) ??
	false;
