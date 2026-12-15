import { api } from "@xolace/backend/convex/_generated/api";
import { useQuery } from "convex/react";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import type { CheckInAnswer, WaitingCard } from "./coming-back-model";

/**
 * A check-in already answered elsewhere, opened on its next step (#1112):
 * Telegram's link after a not-good answer (`answered=1`). The server serves
 * the card only to its owner, with the answer they gave; the check-in then
 * opens answered, on the step for that answer, never asking again. Null once
 * it isn't theirs or has no answer (a vent, a dismiss): the check-in closes.
 * `cardId` undefined skips it.
 */
export function useAnsweredCard(cardId: string | undefined): {
	answer: CheckInAnswer | null;
	card: WaitingCard | null;
	loading: boolean;
} {
	const now = useQueryNow(HOUR_MS);
	const answered = useQuery(
		api.followUps.waiting.getAnswered,
		cardId ? { cardId, now } : "skip"
	);
	return {
		answer: answered?.answer ?? null,
		card: answered?.card ?? null,
		loading: Boolean(cardId) && answered === undefined,
	};
}
