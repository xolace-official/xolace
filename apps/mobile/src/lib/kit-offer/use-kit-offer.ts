import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { type RefObject, useEffect, useRef, useState } from "react";
import type { KitOffer, KitOfferPlace } from "./kit-offer";

function passOn(
	open: RefObject<KitOfferPlace | null>,
	dismiss: (args: { from: KitOfferPlace }) => Promise<unknown>
) {
	const passed = open.current;
	open.current = null;
	if (passed) {
		dismiss({ from: passed }).catch(captureException);
	}
}

/**
 * Tells the server what became of an offered kit item: shown, which is when it
 * counts, and passed on, when they pick something else or leave. Pass the offer
 * only while it's drawn. `refused` once the server says it can't be offered
 * any more (its kit delisted, an escalation, since it was asked for): draw what
 * was there without it.
 */
export function useKitOffer(
	offer: KitOffer | null,
	place: KitOfferPlace | null
) {
	const markShown = useMutation(api.kits.experimentCard.shown);
	const dismiss = useMutation(api.kits.experimentCard.dismiss);
	/** The offer on screen, until they take it or pass on it. */
	const open = useRef<KitOfferPlace | null>(null);
	const key = offer && place ? JSON.stringify([place, offer.itemKey]) : null;
	const sentFor = useRef<string | null>(null);
	const stands = useRef<boolean>(true);
	const [refusedKey, setRefusedKey] = useState<string | null>(null);

	// biome-ignore lint/plugin/no-unreasoned-effect: tells the server (Convex) the offer is on screen, once per offer.
	useEffect(() => {
		if (!(offer && place && key) || sentFor.current === key) {
			return;
		}
		sentFor.current = key;
		open.current = place;
		stands.current = true;
		markShown({
			from: place,
			installId: offer.installId,
			itemKey: offer.itemKey,
		})
			.then((shown) => {
				if (!shown && sentFor.current === key) {
					stands.current = false;
					setRefusedKey(key);
				}
			})
			.catch(captureException);
	}, [key, markShown, offer, place]);

	// biome-ignore lint/plugin/no-unreasoned-effect: a swipe or Android back only unmounts the screen, and leaving that way passes on the offer too.
	useEffect(() => () => passOn(open, dismiss), [dismiss]);

	return {
		/** They chose something else, or left. Nothing once they took it. */
		pass: () => passOn(open, dismiss),
		refused: refusedKey !== null && refusedKey === key,
		/** They're going to try it: leaving is no longer passing on it. False once refused. */
		take: () => {
			if (stands.current) {
				open.current = null;
			}
			return stands.current;
		},
	};
}
