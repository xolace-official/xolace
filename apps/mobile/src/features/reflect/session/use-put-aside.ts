import { useAuth } from "@clerk/expo";
import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation } from "convex/react";
import { pendingPromptOf, useAppStore } from "@/store/store";
import { type Opening, openingFor, sameOpening } from "../reflect-model";
import { reportFailure } from "./report-failure";

const { clearCarried, getCarried } = api.monthlyEvents.prompt;

/**
 * Puts aside for good a monthly or library question they swapped away: Reflect asks
 * it again only if they choose it again. Today's card shows the month's from Xolace's
 * own record, so that goes too, at once. A kept one stays on Today until they answer
 * it or let it go.
 */
export function usePutAside(): (opening: Opening) => void {
	const { userId } = useAuth();
	const clear = useMutation(clearCarried).withOptimisticUpdate(
		(store, { eventId }) => {
			if (store.getQuery(getCarried, {})?.eventId === eventId) {
				store.setQuery(getCarried, {}, null);
			}
		}
	);
	return (opening) => {
		const { clearPendingPrompt, pendingEventPrompt } = useAppStore.getState();
		const chosen = pendingPromptOf(pendingEventPrompt, userId);
		// Over saved words the question can be an older one than the one waiting.
		if (
			chosen &&
			sameOpening(opening, openingFor({ chosen, late: false, line: null }))
		) {
			clearPendingPrompt(userId);
		}
		if (opening.source === "monthly" && opening.ref) {
			clear({
				clerkUserId: userId ?? undefined,
				eventId: opening.ref as Id<"monthlyEvents">,
			}).catch(reportFailure);
		}
	};
}
