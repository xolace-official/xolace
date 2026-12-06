import { api } from "@xolace/backend/api";
import { useAction, useQuery } from "convex/react";
import * as Clipboard from "expo-clipboard";
import { usePostHog } from "posthog-react-native";
import { useEffect, useReducer, useState } from "react";
import { Share } from "react-native";
import { toast } from "@/components/shared/toast";
import {
	claimDelay,
	PROCESSING_TIMEOUT_MS,
} from "@/features/purchases/pack-purchase-model";
import { useRevenueCat } from "@/features/purchases/revenuecat-context";
import { GIFTS_COPY } from "../copy";
import { giftPurchase, IDLE, isBusy, isWaiting } from "./gift-purchase-model";
import type { Give } from "./give-data";
import {
	giftOffersFrom,
	givenView,
	offersView,
	readyView,
	statusLine,
} from "./give-model";

const C = GIFTS_COPY.give;
const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

/**
 * Settings › Give a gift (#1024): the credit gifts for sale, the store
 * purchase, then the app's post-purchase action until the gift shows in
 * "Gifts you've given" (on the pack claim's schedule; a failed try is
 * silent, since the next one or RevenueCat's webhook records it), and the
 * share sheet and clipboard for a gift's link and code.
 */
export function useGive(): Give {
	const posthog = usePostHog();
	const { offerings, buyGift } = useRevenueCat();
	const recordPurchases = useAction(api.gifts.give.recordPurchases);
	const given = useQuery(api.gifts.give.given, {});
	const [purchase, dispatch] = useReducer(giftPurchase, IDLE);
	const [tries, setTries] = useState(0);
	const offers = giftOffersFrom(offerings);
	const recording = purchase.step === "recording";
	const waiting = isWaiting(purchase);

	// Also on the step: the gift may have landed while the store sheet was up.
	useEffect(() => {
		if (given) {
			dispatch({ gifts: given, type: "given" });
		}
	}, [given, purchase.step]);

	useEffect(() => {
		if (!recording) {
			return;
		}
		const id = setTimeout(
			() => dispatch({ type: "timeout" }),
			PROCESSING_TIMEOUT_MS
		);
		return () => clearTimeout(id);
	}, [recording]);

	// Record until the gift shows: at once, then a few retries further apart.
	useEffect(() => {
		const delay = waiting ? claimDelay(tries) : null;
		if (delay === null) {
			return;
		}
		const id = setTimeout(() => {
			setTries((made) => made + 1);
			recordPurchases({}).catch(() => {
				// The next try, or the webhook, records it instead.
			});
		}, delay);
		return () => clearTimeout(id);
	}, [waiting, tries, recordPurchases]);

	async function buy(productId: string) {
		const offer = offers.find((o) => o.id === productId);
		// Not knowing the gifts given before, the new one can't be told apart.
		if (!(offer && given) || isBusy(purchase)) {
			return;
		}
		dispatch({ known: given.map((g) => g.id), productId, type: "buy" });
		const result = await buyGift(offer.pkg);
		if (result !== "bought") {
			dispatch({ type: result });
			if (result === "failed") {
				toast(C.status.failed, {
					description: C.status.failedHint,
					variant: "danger",
				});
			}
			return;
		}
		setTries(0);
		dispatch({ type: "bought" });
	}

	const giftById = (giftId: string) => given?.find((g) => g.id === giftId);

	async function share(giftId: string) {
		const gift = giftById(giftId);
		if (!gift) {
			return;
		}
		const { action } = await Share.share({
			message: C.share(gift.link, gift.code),
		});
		if (action === Share.sharedAction) {
			posthog.capture("gift_link_shared", { kind: gift.kind });
		}
	}

	async function copyCode(giftId: string) {
		const gift = giftById(giftId);
		if (!gift) {
			return;
		}
		await Clipboard.setStringAsync(gift.code);
		toast(C.ready.copied);
	}

	return {
		actions: {
			buy: (productId) => {
				buy(productId).catch(() => undefined);
			},
			copyCode: (giftId) => {
				copyCode(giftId).catch(() => undefined);
			},
			share: (giftId) => {
				share(giftId).catch(() => undefined);
			},
		},
		state: {
			given: given && givenView(given, (ms) => DAY.format(ms)),
			offers: offersView(given ? offers : [], purchase),
			ready: readyView(purchase, given),
			status: statusLine(purchase),
		},
	};
}
