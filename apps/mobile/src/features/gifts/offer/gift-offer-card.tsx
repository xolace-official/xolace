import { useRef } from "react";
import { GlassBanner } from "@/components/shared/glass-banner";
import { GIFT_OFFER_COPY } from "./copy";
import { type DueGiftOffer, giftOfferLine } from "./gift-offer-model";

const C = GIFT_OFFER_COPY;

/**
 * The gift offer card (#1035): the glass banner, under the status bar for a
 * few seconds. A tap opens Give a gift; leaving it untapped is a dismissal,
 * as passing over the Plus offer is.
 */
export function GiftOfferCard({
	offer,
	onOpen,
	onDismiss,
	onGone,
}: {
	offer: DueGiftOffer;
	onOpen: () => void;
	onDismiss: () => void;
	/** It has left the screen, tapped or not. */
	onGone: () => void;
}) {
	const opened = useRef<boolean>(false);
	return (
		<GlassBanner
			caption={C.caption}
			content={giftOfferLine(offer)}
			eyebrow={C.eyebrow}
			hint={C.hint}
			onDismiss={() => {
				if (!opened.current) {
					onDismiss();
				}
				onGone();
			}}
			onPress={() => {
				// A second tap while the banner leaves would open Give a gift twice.
				if (opened.current) {
					return;
				}
				opened.current = true;
				onOpen();
			}}
		/>
	);
}
