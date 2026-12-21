import { api } from "@xolace/backend/convex/_generated/api";
import { useMutation } from "convex/react";
import { toast } from "@/components/shared/toast";
import { playErrorNotice } from "@/lib/haptics";
import type { WaitingCard } from "./coming-back-model";
import { CHECK_IN } from "./copy";

/**
 * Don't check in about this, on a moment's check-in (#1249): Xolace's guess
 * about the moment is declined and its card closes, so the check-in closes
 * too. It claims the card while it goes (as an answer does), so an answer
 * can't race it, and releases it if the decline fails.
 */
export function useDeclineMoment(
	card: WaitingCard | null,
	hold: { claim: () => boolean; release: () => void },
	close: () => void
): () => void {
	const declineMoment = useMutation(api.followUps.eventCheckIn.decline);
	const decline = async () => {
		if (card?.checkInKind !== "moment" || !hold.claim()) {
			return;
		}
		const outcome = await declineMoment({ cardId: card._id }).catch(() => null);
		if (outcome === null) {
			hold.release();
			playErrorNotice();
			toast(CHECK_IN.decline.failed);
			return;
		}
		// Gone: there was no guess left to decline, but the card closed.
		if (outcome === "declined") {
			toast(CHECK_IN.decline.declined);
		}
		close();
	};
	return () => {
		decline().catch(() => undefined);
	};
}
