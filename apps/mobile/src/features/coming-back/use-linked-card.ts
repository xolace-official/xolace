import { api } from "@xolace/backend/convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { usePostHog } from "posthog-react-native";
import { useEffect, useState } from "react";
import type { WaitingCard } from "./coming-back-model";

/**
 * The check-in opened from a link that names only its card: the widget's
 * Check in (#953). A widget is a public surface, so the link carries the id
 * and never the card's words (ADR 0005); the card comes from the server.
 *
 * Opening the app this way is coming back, so it marks the return first (a
 * still-pending card becomes ready, as Today's host would on a normal open),
 * then reads the waiting card and marks it shown. When the widget's card is
 * no longer the one waiting (answered on another channel, replaced, expired
 * while the widget was out of date), it opens the card waiting now; with none
 * waiting it comes back null and the check-in closes. `cardId` undefined
 * skips all of it.
 */
export function useLinkedCard(
	cardId: string | undefined,
	from: string | undefined
): { card: WaitingCard | null; loading: boolean } {
	const posthog = usePostHog();
	const markReturn = useMutation(api.followUps.markReturn);
	const markShown = useMutation(api.followUps.markShown);
	const [returned, setReturned] = useState(false);

	useEffect(() => {
		if (!cardId) {
			return;
		}
		let live = true;
		// Its promise settles once the waiting card reflects the return.
		markReturn({})
			.catch(() => undefined)
			.finally(() => live && setReturned(true));
		return () => {
			live = false;
		};
	}, [cardId, markReturn]);

	const waiting = useQuery(
		api.followUps.waiting.getWaitingCard,
		cardId && returned ? {} : "skip"
	);
	const found = cardId ? (waiting ?? null) : null;
	// Kept once found: answering resolves the card, which stops it waiting (or
	// lets another card wait), and the check-in still has its next step to show.
	const [kept, setKept] = useState<WaitingCard | null>(null);
	if (found && !kept) {
		setKept(found);
	}
	const card = kept ?? found;

	// Once per card: tier and escalation never change for one card.
	const shownId = card?._id;
	const tier = card?.tier;
	const escalationDerived = card?.escalationDerived ?? false;
	useEffect(() => {
		if (!(shownId && tier)) {
			return;
		}
		markShown({ cardId: shownId }).catch(() => undefined);
		posthog.capture("follow_up_shown", {
			escalation_derived: escalationDerived,
			source: from ?? "link",
			tier,
		});
	}, [shownId, tier, escalationDerived, from, markShown, posthog]);

	const waitingForCard = Boolean(cardId) && card === null;
	const stillReading = !returned || waiting === undefined;
	return { card, loading: waitingForCard && stillReading };
}
