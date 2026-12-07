import { router, usePathname } from "expo-router";
import { useEffect, useState } from "react";
import { GiftOfferCard } from "./gift-offer-card";
import { offerPathOpen } from "./gift-offer-model";
import { type ShownGiftOffer, useGiftOffer } from "./use-gift-offer";

/**
 * The gift offer (#1035), mounted while someone is signed in: when one is
 * due and they're on Today, Letters or You, it draws the card and records
 * the show in the same moment, so a show is never counted for a card that
 * didn't draw. The record moves the server's facts on; the card stays until
 * it leaves. Once per mount, so a failed record never brings it back. In the
 * app only: nothing here reaches push, email or Telegram.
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
	const open = revealed && offerPathOpen(pathname, isPresented(pathname));
	const { due } = state;

	useEffect(() => {
		if (!(open && due) || offered) {
			return;
		}
		setOffered(true);
		setShowing(actions.show(due));
	}, [open, due, offered, actions]);

	if (!showing) {
		return null;
	}
	return (
		<GiftOfferCard
			offer={showing}
			onDismiss={() => actions.dismiss(showing)}
			onGone={() => setShowing(null)}
			onOpen={() => {
				actions.open(showing);
				router.push("/settings/gifts");
			}}
		/>
	);
}
