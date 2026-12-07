import { router, usePathname } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { GiftOfferCard } from "./gift-offer-card";
import { offerMayStay, offerPathOpen } from "./gift-offer-model";
import { type ShownGiftOffer, useGiftOffer } from "./use-gift-offer";

/**
 * The gift offer (#1035), mounted while someone is signed in: when one is
 * due and they're on Today, Letters or You, it draws the card and records
 * the show in the same moment, so a show is never counted for a card that
 * didn't draw. The record moves the server's facts on; the card stays until
 * it leaves, or until they leave those places or a safeguard turns on, when
 * it goes at once (a dismissal unless they tapped it). Once per mount, so a
 * failed record never brings it back. In the app only: nothing here reaches
 * push, email or Telegram.
 */
export function GiftOfferHost({
	isPresented,
	revealed,
}: {
	isPresented: (pathname: string) => boolean;
	/** The launch cover has gone. */
	revealed: boolean;
}) {
	const pathname = usePathname();
	const { state, actions } = useGiftOffer();
	const [showing, setShowing] = useState<ShownGiftOffer | null>(null);
	const [offered, setOffered] = useState(false);
	const tapped = useRef(false);
	const open = revealed && offerPathOpen(pathname, isPresented(pathname));
	const { due, safeguardActive } = state;
	const mayStay = offerMayStay(open, safeguardActive);

	useEffect(() => {
		if (!(open && due) || offered) {
			return;
		}
		setOffered(true);
		setShowing(actions.show(due));
	}, [open, due, offered, actions]);

	useEffect(() => {
		if (!showing || mayStay) {
			return;
		}
		if (!tapped.current) {
			actions.dismiss(showing);
		}
		setShowing(null);
	}, [showing, mayStay, actions]);

	if (!showing) {
		return null;
	}
	return (
		<GiftOfferCard
			offer={showing}
			onDismiss={() => actions.dismiss(showing)}
			onGone={() => setShowing(null)}
			onOpen={() => {
				tapped.current = true;
				actions.open(showing);
				router.push("/settings/gifts");
			}}
		/>
	);
}
