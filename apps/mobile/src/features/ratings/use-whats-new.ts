import { router, useLocalSearchParams } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useEffect } from "react";
import { LATEST_RELEASE } from "@/lib/release-notes";
import { useAppStore } from "@/store/store";
import { markSeen } from "./ratings-model";
import type { WhatsNew } from "./whats-new-data";

// biome-ignore lint/style/useConsistentTypeDefinitions: expo-router's useLocalSearchParams needs an index signature, which an interface lacks.
type Params = {
	next?: "rate" | "close";
};

export function useWhatsNew(): WhatsNew {
	const { next } = useLocalSearchParams<Params>();
	const posthog = usePostHog();
	const entry = LATEST_RELEASE;

	// biome-ignore lint/plugin/no-unreasoned-effect: marks the release seen in the store and tracks whats_new_shown in PostHog.
	useEffect(() => {
		const s = useAppStore.getState();
		const seen = markSeen(s.ratings.seen, entry.id);
		if (seen !== s.ratings.seen) {
			s.setRatings({ seen });
		}
		posthog.capture("whats_new_shown", {
			next: next ?? "close",
			release: entry.id,
		});
	}, [posthog, next]);

	return {
		actions: {
			continue: () => {
				if (next === "rate") {
					router.push({
						params: { from: "whatsnew" },
						pathname: "/ratings/rate",
					});
				} else {
					router.back();
				}
			},
		},
		state: { entry },
	};
}
