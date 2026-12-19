import { api } from "@xolace/backend/api";
import { useObserve } from "expo-observe";
import { usePostHog } from "posthog-react-native";
import { useEffect, useRef } from "react";
import { usePaywall } from "@/features/purchases/use-paywall";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import type { MomentsScreenData } from "@/features/you/moments/moments-data";
import { itemsOf } from "@/features/you/moments/moments-model";
import { useQueryUtcDay } from "@/lib/convex/use-query-now";
import {
	useStablePaginatedQuery,
	useStableQuery,
} from "@/lib/convex/use-stable-query";

const PAGE = 15;
const FEATURE = "timeline_extended";

export function useMoments(): MomentsScreenData {
	const now = useQueryUtcDay();
	const { results, status, loadMore } = useStablePaginatedQuery(
		api.sessions.listForTimeline,
		{ now },
		{ initialNumItems: PAGE }
	);
	const windowInfo = useStableQuery(api.sessions.getTimelineWindowInfo, {
		now,
	});
	const { status: plus } = usePlusEntitlement();
	const posthog = usePostHog();
	const openPaywall = usePaywall((s) => s.open);
	const { markInteractive } = useObserve();
	const seen = useRef<boolean>(false);
	const loading = status === "LoadingFirstPage";

	// biome-ignore lint/plugin/no-unreasoned-effect: marks the screen interactive (expo-observe) once it has loaded.
	useEffect(() => {
		if (!loading) {
			markInteractive();
		}
	}, [loading, markInteractive]);

	const hidden =
		plus === "free" &&
		status === "Exhausted" &&
		windowInfo?.hasOlderSessions === true;

	return {
		actions: {
			doorSeen: () => {
				if (seen.current) {
					return;
				}
				seen.current = true;
				posthog.capture("teaser_viewed", { feature: FEATURE });
			},
			loadMore: () => loadMore(PAGE),
			seeAll: () => {
				posthog.capture("premium_gate_hit", { feature: FEATURE });
				openPaywall(FEATURE);
			},
		},
		state: loading
			? undefined
			: {
					canLoadMore: status === "CanLoadMore",
					items: itemsOf(results, new Date()),
					loadingMore: status === "LoadingMore",
					windowDays: hidden ? (windowInfo?.windowDays ?? null) : null,
				},
	};
}
