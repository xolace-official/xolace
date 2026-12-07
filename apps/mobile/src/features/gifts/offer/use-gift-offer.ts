import * as Sentry from "@sentry/react-native";
import { api } from "@xolace/backend/convex/_generated/api";
import type { Id } from "@xolace/backend/convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { usePostHog } from "posthog-react-native";
import { trackGiftOffer } from "@/lib/gift-analytics";
import { useAppStore } from "@/store/store";
import { type DueGiftOffer, dueGiftOffer } from "./gift-offer-model";

/** A card on screen, and its show being recorded: what closing it needs. */
export type ShownGiftOffer = DueGiftOffer & {
	record: Promise<Id<"gift_offers"> | null>;
};

/**
 * The gift offer's data hook (#1035), its one Convex and PostHog caller:
 * what's due now, and recording a show, an open or a dismissal on the
 * account. The server sends the show to analytics; this sends the taps.
 * Recording never blocks the card: a failure is reported and dropped.
 */
export function useGiftOffer(): {
	state: { due: DueGiftOffer | null; safeguardActive: boolean };
	actions: {
		show: (due: DueGiftOffer) => ShownGiftOffer;
		open: (offer: ShownGiftOffer) => void;
		dismiss: (offer: ShownGiftOffer) => void;
	};
} {
	const context = useQuery(api.gifts.offer.context);
	const plusShownSessionId = useAppStore((s) => s.plusOfferShownSessionId);
	const shown = useMutation(api.gifts.offer.shown);
	const opened = useMutation(api.gifts.offer.opened);
	const dismissed = useMutation(api.gifts.offer.dismissed);
	const posthog = usePostHog();

	const report = (error: unknown) => {
		Sentry.captureException(error);
		return null;
	};
	const close = async ({ record }: ShownGiftOffer, mutation: typeof opened) => {
		const offerId = await record;
		if (offerId) {
			await mutation({ offerId });
		}
	};

	return {
		actions: {
			dismiss: (offer) => {
				trackGiftOffer(posthog, "dismissed", offer.moment);
				close(offer, dismissed).catch(report);
			},
			open: (offer) => {
				trackGiftOffer(posthog, "opened", offer.moment);
				close(offer, opened).catch(report);
			},
			show: (due) => ({
				...due,
				record: shown({ moment: due.moment }).catch(report),
			}),
		},
		state: {
			due: dueGiftOffer(context, plusShownSessionId),
			safeguardActive: context?.safeguardActive === true,
		},
	};
}
