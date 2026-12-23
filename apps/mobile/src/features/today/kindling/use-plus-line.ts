import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { usePostHog } from "posthog-react-native";
import { useState } from "react";
import { pitchAllowed } from "@/features/purchases/plus-offer-policy";
import type { PlusStatus } from "@/features/purchases/plus-status";
import { usePaywall } from "@/features/purchases/use-paywall";
import { usePitchFacts } from "@/features/purchases/use-pitch-facts";
import {
	KINDLING_LINE,
	trackPlusLineShown,
	trackPlusLineTapped,
} from "@/lib/kindling-analytics";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";

/** The last kindling the line was seen on, kept on the device. */
const SEEN_KEY = "today-plus-line-kindling";

export interface PlusLine {
	/** They saw it: recorded once per kindling. */
	markSeen: () => void;
	open: () => void;
	shows: boolean;
}

/**
 * The quiet Xolace+ line on a free user's kindling (#1337). It follows the pitch
 * rules without counting as a pitch: it never uses up the one at session end.
 *
 * It sits there for days, so "not two sessions running" only decides when it may
 * first be seen on a kindling. Once seen it stays as sessions pass, until a
 * safeguard, the cooldown or the full stop hides it.
 */
export function usePlusLine(
	active: FunctionReturnType<typeof api.paths.getActive> | undefined,
	plan: PlusStatus
): PlusLine {
	const { facts } = usePitchFacts(plan === "free");
	const posthog = usePostHog();
	const [seenOn, setSeenOn] = useState(() =>
		zustandJSONStorage.getItem(SEEN_KEY)
	);
	const pathId = active?.plusLine ? active._id : null;
	const seen = pathId !== null && seenOn === pathId;
	const shows =
		plan === "free" &&
		pathId !== null &&
		facts !== null &&
		pitchAllowed(
			seen ? { ...facts, previousSessionId: null, sessionId: null } : facts
		);
	return {
		markSeen: () => {
			if (!shows || seen) {
				return;
			}
			setSeenOn(pathId);
			zustandJSONStorage.setItem(SEEN_KEY, pathId).catch(() => undefined);
			trackPlusLineShown(posthog, pathId);
		},
		open: () => {
			if (pathId !== null) {
				trackPlusLineTapped(posthog, pathId);
			}
			usePaywall.getState().open(KINDLING_LINE);
		},
		shows,
	};
}
