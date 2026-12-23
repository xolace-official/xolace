import { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import type { PitchContext } from "@/features/purchases/plus-offer-policy";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { useAppStore } from "@/store/store";

type OfferContext = FunctionReturnType<typeof api.plusOffers.offerContext>;

/**
 * What `pitchAllowed` and `pitchesRest` go by: the server's half and this phone's. `facts` is
 * null for a user on Plus and while the server hasn't answered, so nothing is
 * pitched then. `context` is the server's answer as it came. `ask` false leaves
 * the server alone.
 */
export function usePitchFacts(ask = true): {
	context: OfferContext | undefined;
	facts: PitchContext | null;
} {
	const now = useQueryNow(HOUR_MS);
	const context = useStableQuery(
		api.plusOffers.offerContext,
		ask ? { now } : "skip"
	);
	const lastDismissedAt = useAppStore(
		(s) => s.plusOfferLastDismissedAt.session_close
	);
	const dismissalCount = useAppStore((s) => s.plusOfferDismissalCount);
	const fullStopSince = useAppStore((s) => s.plusOfferFullStopAt);
	const shownSessionId = useAppStore((s) => s.plusOfferShownSessionId);
	return {
		context,
		facts: context
			? {
					dismissalCount,
					fullStopSince,
					giftShownSessionId: context.giftOfferSessionId,
					lastDismissedAt,
					now: context.now,
					previousSessionId: context.previousSessionId,
					safeguardActive: context.safeguardActive,
					sessionId: context.sessionId,
					shownSessionId,
				}
			: null,
	};
}
