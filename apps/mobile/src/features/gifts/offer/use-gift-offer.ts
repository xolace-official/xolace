import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation } from "convex/react";
import { usePostHog } from "posthog-react-native";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { trackGiftOffer } from "@/lib/gift-analytics";
import { useAppStore } from "@/store/store";
import { type DueGiftOffer, dueGiftOffer } from "./gift-offer-model";

/** A card the server recorded a show for: what drawing and closing it needs. */
export type ShownGiftOffer = DueGiftOffer & { offerId: Id<"gift_offers"> };

/**
 * The gift offer's data hook (#1035), its one Convex and PostHog caller:
 * what's due now, and recording a show, an open or a dismissal on the
 * account. The server sends the show to analytics; this sends the taps.
 * A show the server refuses (the moment passed, a safeguard, the age) or
 * fails to record is no card: null, and a failure is reported. Closing never
 * blocks: a failure is reported and dropped.
 */
export function useGiftOffer(): {
	state: { due: DueGiftOffer | null; safeguardActive: boolean };
	actions: {
		show: (due: DueGiftOffer) => Promise<ShownGiftOffer | null>;
		open: (offer: ShownGiftOffer) => void;
		dismiss: (offer: ShownGiftOffer) => void;
	};
} {
	const context = useStableQuery(api.gifts.offer.context, {
		now: useQueryNow(HOUR_MS),
	});
	const plusShownSessionId = useAppStore((s) => s.plusOfferShownSessionId);
	const shown = useMutation(api.gifts.offer.shown);
	const opened = useMutation(api.gifts.offer.opened);
	const dismissed = useMutation(api.gifts.offer.dismissed);
	const posthog = usePostHog();

	const report = (error: unknown) => {
		captureException(error);
		return null;
	};
	const close = ({ offerId }: ShownGiftOffer, mutation: typeof opened) =>
		mutation({ offerId });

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
			show: async (due) => {
				const offerId = await shown({ moment: due.moment }).catch(report);
				return offerId ? { ...due, offerId } : null;
			},
		},
		state: {
			due: dueGiftOffer(context, plusShownSessionId),
			safeguardActive: context?.safeguardActive === true,
		},
	};
}
