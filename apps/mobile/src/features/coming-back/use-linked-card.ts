import { api } from "@xolace/backend/convex/_generated/api";
import { useMutation } from "convex/react";
import { usePostHog } from "posthog-react-native";
import { useEffect, useState } from "react";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { type WaitingCard, withLiveAnchor } from "./coming-back-model";

/**
 * The check-in opened from a link that names only its card: the widget's
 * Check in (#953). A widget is a public surface, so the link carries the id
 * and never the card's words (ADR 0005); the card comes from the server.
 *
 * Opening the app this way is coming back, so it marks the return first: the
 * named card, still pending, becomes ready at once, since the tap is the
 * return (an event check-in's push may name a session's card, #1249);
 * then reads the card it names and marks it shown. The named card opens even
 * when another card is waiting.
 * When the named card no longer waits (answered on another channel, replaced,
 * expired while the widget was out of date), it opens the card waiting now;
 * with none waiting it comes back null and the check-in closes. `cardId`
 * undefined skips all of it.
 */
export function useLinkedCard(
	cardId: string | undefined,
	from: string | undefined
): { card: WaitingCard | null; loading: boolean } {
	const posthog = usePostHog();
	const markReturn = useMutation(api.followUps.markReturn);
	const markShown = useMutation(api.followUps.markShown);
	const [returned, setReturned] = useState(false);

	// biome-ignore lint/plugin/no-unreasoned-effect: marks the return on the server (Convex) before a linked card shows.
	useEffect(() => {
		if (!cardId) {
			return;
		}
		let live = true;
		// Its promise settles once the waiting card reflects the return.
		markReturn({ cardId })
			.catch(() => undefined)
			.finally(() => live && setReturned(true));
		return () => {
			live = false;
		};
	}, [cardId, markReturn]);

	// A query can't read the clock: the card's wait moves by the hour, and an
	// event's version turns over at their midnight (useQueryNow does both).
	const now = useQueryNow(HOUR_MS);
	const waiting = useStableQuery(
		api.followUps.waiting.getWaitingCard,
		cardId && returned ? { cardId, now } : "skip"
	);
	const found = cardId ? (waiting ?? null) : null;
	// Kept once found: answering resolves the card, which stops it waiting (or
	// lets another card wait), and the check-in still has its next step to show.
	// While it waits, it takes the anchor the server asks now, and only its.
	const [kept, setKept] = useState<WaitingCard | null>(null);
	const refreshed = withLiveAnchor(kept, found);
	if (found && !kept) {
		setKept(found);
	} else if (refreshed !== kept) {
		setKept(refreshed);
	}
	const card = kept ?? found;

	// Once per card: tier and escalation never change for one card.
	const shownId = card?._id;
	const tier = card?.tier;
	const escalationDerived = card?.escalationDerived ?? false;
	// biome-ignore lint/plugin/no-unreasoned-effect: marks the linked card shown (Convex, PostHog) once it's shown.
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
