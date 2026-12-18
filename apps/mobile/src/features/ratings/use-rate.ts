import { router, useIsFocused, useLocalSearchParams } from "expo-router";
import { isAvailableAsync, requestReview } from "expo-store-review";
import { usePostHog } from "posthog-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { Linking } from "react-native";
import { playAffirmativePress } from "@/lib/haptics";
import { reviewUrl } from "@/lib/store-review";
import { useAppStore } from "@/store/store";
import type { Rate } from "./rate-data";

// biome-ignore lint/style/useConsistentTypeDefinitions: expo-router's useLocalSearchParams needs an index signature, which an interface lacks.
type Params = {
	from?: "open" | "whatsnew" | "settings";
};

const openReview = () => {
	Linking.openURL(reviewUrl(process.env.EXPO_OS)).catch(() => undefined);
};

export function useRate(): Rate {
	const { from } = useLocalSearchParams<Params>();
	const posthog = usePostHog();
	const focused = useIsFocused();
	const setRatings = useAppStore((s) => s.setRatings);
	const noteAt = useAppStore((s) => s.ratings.noteAt);
	const [rated, setRated] = useState(false);
	const [openedAt] = useState(Date.now);
	const closed = useRef<boolean>(false);

	// biome-ignore lint/plugin/no-unreasoned-effect: tracks rating_ask_shown in PostHog.
	useEffect(() => {
		posthog.capture("rating_ask_shown", { from: from ?? "open" });
	}, [posthog, from]);

	// biome-ignore lint/plugin/no-manual-memo: in the close-on-blur effect's deps.
	const close = useCallback(() => {
		if (closed.current) {
			return;
		}
		closed.current = true;
		router.dismiss(from === "whatsnew" ? 2 : 1);
	}, [from]);

	const sentHere = noteAt !== null && noteAt >= openedAt;
	// biome-ignore lint/plugin/no-unreasoned-effect: dismisses the sheet through the router once a note sent from it arrives while focused.
	useEffect(() => {
		if (focused && sentHere) {
			close();
		}
	}, [focused, sentHere, close]);

	return {
		actions: {
			close: () => {
				posthog.capture("rating_ask_closed", { rated });
				close();
			},
			rate: () => {
				setRatings({ ratedAt: Date.now() });
				posthog.capture("rating_rate_tapped");
				isAvailableAsync()
					.then((available) => (available ? requestReview() : openReview()))
					.catch(openReview);
				setRated(true);
				playAffirmativePress();
			},
			tellUs: () => router.push("/ratings/tell-us"),
			write: () => {
				setRatings({ wroteAt: Date.now() });
				posthog.capture("rating_review_tapped");
				openReview();
			},
		},
		state: { rated },
	};
}
