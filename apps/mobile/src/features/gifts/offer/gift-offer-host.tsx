import { usePathname } from "expo-router";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { sendRoute } from "@/lib/navigation-gate";
import { GiftOfferCard } from "./gift-offer-card";
import { offerMayStay, offerPathOpen } from "./gift-offer-model";
import { type ShownGiftOffer, useGiftOffer } from "./use-gift-offer";

/**
 * The gift offer (#1035), mounted while someone is signed in: when one is
 * due and they're on Today, Letters or You, it asks the server to record the
 * show and draws the card only once it has, so two devices can't both show
 * one moment and the server's own checks (age, safeguard) have the last word.
 * The card stays until it leaves, or until they leave those places or a
 * safeguard turns on, when it goes at once (a dismissal unless they tapped
 * it); a show recorded after they left, or after the host unmounted, is dismissed without drawing. Once per
 * mount, so a refused or failed record never brings it back. In the app only:
 * nothing here reaches push, email or Telegram. A kept link, or the prompt for
 * one, goes first (`linkFirst`): its sheet would cover the card, which would then
 * count as dismissed and spend the moment.
 */
export function GiftOfferHost({
	isPresented,
	linkFirst,
	uncovered,
}: {
	isPresented: (pathname: string) => boolean;
	/** A kept link or its prompt is about to open, or is up (`useLinkOpensFirst`). */
	linkFirst: boolean;
	/** Nothing covers the app: the launch cover has gone and the app lock is open. */
	uncovered: boolean;
}) {
	const pathname = usePathname();
	const { state, actions } = useGiftOffer();
	const [showing, setShowing] = useState<ShownGiftOffer | null>(null);
	const [offered, setOffered] = useState(false);
	const tapped = useRef<boolean>(false);
	const open = uncovered && offerPathOpen(pathname, isPresented(pathname));
	const { due, safeguardActive } = state;
	const mayStay = offerMayStay(open, safeguardActive);
	/** Read when the record lands, which may be after they left. */
	const mayStayNow = useEffectEvent(() => mayStay);
	/** The host unmounted (they signed out) while a show was being recorded. */
	const gone = useRef<boolean>(false);

	// biome-ignore lint/plugin/no-unreasoned-effect: marks the host gone on unmount, so a show the server records after that is dismissed with it.
	useEffect(() => {
		gone.current = false;
		return () => {
			gone.current = true;
		};
	}, []);

	// biome-ignore lint/plugin/no-unreasoned-effect: asks the server to record the offer's show once it's due here, then draws or dismisses it.
	useEffect(() => {
		if (!(open && due) || offered || linkFirst) {
			return;
		}
		setOffered(true);
		actions.show(due).then((offer) => {
			if (!offer) {
				return;
			}
			if (!gone.current && mayStayNow()) {
				setShowing(offer);
			} else {
				actions.dismiss(offer);
			}
		});
	}, [open, due, offered, linkFirst, actions]);

	// biome-ignore lint/plugin/no-unreasoned-effect: dismisses a shown offer with the server once they leave or a safeguard turns on.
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
				sendRoute({ action: "push", href: "/settings/gifts" });
			}}
		/>
	);
}
