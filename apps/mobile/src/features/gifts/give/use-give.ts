import { useAuth } from "@clerk/expo";
import { api } from "@xolace/backend/api";
import { useAction, useQuery } from "convex/react";
import { setStringAsync } from "expo-clipboard";
import { usePostHog } from "posthog-react-native";
import { useEffect, useReducer, useRef, useState } from "react";
import { Share } from "react-native";
import { toast } from "@/components/shared/toast";
import {
	claimDelay,
	PROCESSING_TIMEOUT_MS,
} from "@/features/purchases/pack-purchase-model";
import { useRevenueCat } from "@/features/purchases/revenuecat-context";
import { trackGiftLinkShared } from "@/lib/gift-analytics";
import { GIFTS_COPY } from "../copy";
import {
	giftPurchase,
	IDLE,
	isBusy,
	isWaiting,
	toSign,
} from "./gift-purchase-model";
import type { Give } from "./give-data";
import {
	giftCard,
	giftOffersFrom,
	givenView,
	offersView,
	statusLine,
} from "./give-model";
import {
	dropPendingSignature,
	keepPendingSignature,
	pendingSignatureOf,
	setGiving,
} from "./sign/pending-signature";
import { resumed } from "./sign/pending-signature-model";
import { useSignature } from "./sign/use-signature";

const C = GIFTS_COPY.give;
const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const formatDay = (ms: number) => DAY.format(ms);

/**
 * Settings › Give a gift (#1024): the credit gifts for sale, the store
 * purchase, then the app's post-purchase action until the gift shows in
 * "Gifts you've given" (on the pack claim's schedule; a failed try is
 * silent, since the next one or RevenueCat's webhook records it), and the
 * share sheet and clipboard for a gift's link and code. A name and note
 * are checked before the store sheet and signed onto the gift once it
 * shows (#1026, `useSignature`). A signed gift bought and not yet recorded
 * is kept on the device: this screen picks its wait back up when it opens
 * again, and `GiftSignatureHost` signs it while this screen is away.
 */
export function useGive(): Give {
	const posthog = usePostHog();
	const { offerings, buyGift } = useRevenueCat();
	const recordPurchases = useAction(api.gifts.give.recordPurchases);
	const given = useQuery(api.gifts.give.given, {});
	const { userId } = useAuth();
	const [purchase, dispatch] = useReducer(giftPurchase, userId, (id) => {
		const kept = pendingSignatureOf(id);
		return kept ? resumed(kept) : IDLE;
	});
	const [tries, setTries] = useState(0);
	const [picked, setPicked] = useState<string | null>(null);
	const signing = toSign(purchase);
	const signer = useSignature(isBusy(purchase) || signing !== null);
	/** The last gift is still to be signed: a new one would race its words. */
	const held = signing !== null || signer.signing;
	/** Set before the first await: a second tap during the check starts nothing. */
	const buyingNow = useRef(false);
	const offers = giftOffersFrom(offerings);
	const recording = purchase.step === "recording";
	const waiting = isWaiting(purchase);

	// While this screen is up it signs its own gift; the host takes over after.
	// biome-ignore lint/plugin/no-unreasoned-effect: marks in the pending-signature store that this screen signs its own gift while mounted.
	useEffect(() => {
		setGiving(true);
		return () => setGiving(false);
	}, []);

	// Also on the step: the gift may have landed while the store sheet was up.
	// biome-ignore lint/correctness/useExhaustiveDependencies: purchase.step is a trigger: it re-reads `given` after the store sheet closes.
	// biome-ignore lint/plugin/no-unreasoned-effect: feeds Convex's given gifts into the purchase reducer, so a wait ends when the bought gift shows.
	useEffect(() => {
		if (given) {
			dispatch({ gifts: given, type: "given" });
		}
	}, [given, purchase.step]);

	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that gives up waiting for the store's purchase to record.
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

	// Sign the gift just recorded, once.
	// biome-ignore lint/plugin/no-unreasoned-effect: signs the gift through Convex once it shows, and drops the kept signature.
	useEffect(() => {
		// The id as the server listed it, typed, rather than the reducer's string.
		const gift = signing && given?.find((g) => g.id === signing.giftId);
		if (signing && gift) {
			dispatch({ type: "signed" });
			signer.sign(gift.id, signing.signature).then(() => {
				// Signed, or the giver was told it wasn't: nothing is left to keep.
				if (userId) {
					dropPendingSignature(userId);
				}
			});
		}
	}, [signing, given, signer, userId]);

	// Record until the gift shows: at once, then a few retries further apart.
	// biome-ignore lint/plugin/no-unreasoned-effect: a retry timer that asks the server to record the purchase until the gift shows.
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
		if (
			!(offer && given) ||
			isBusy(purchase) ||
			held ||
			signer.checking ||
			buyingNow.current
		) {
			return;
		}
		buyingNow.current = true;
		try {
			await buyOffer(offer, productId, given);
		} finally {
			buyingNow.current = false;
		}
	}

	async function buyOffer(
		offer: (typeof offers)[number],
		productId: string,
		gifts: NonNullable<typeof given>
	) {
		const known = gifts.map((g) => g.id);
		const checked = await signer.checked(productId);
		if (!checked.ok) {
			return;
		}
		setPicked(null);
		dispatch({ known, productId, signature: checked.signature, type: "buy" });
		const result = await buyGift(offer.pkg);
		if (result === "cancelled" || result === "failed") {
			dispatch({ type: result });
			if (result === "failed") {
				toast(C.status.failed, {
					description: C.status.failedHint,
					variant: "danger",
				});
			}
			return;
		}
		// From here the gift exists, or will once a pending payment clears,
		// whether or not this screen sees it recorded.
		if (userId && checked.signature) {
			keepPendingSignature(userId, {
				known,
				productId,
				signature: checked.signature,
			});
		}
		setTries(0);
		dispatch({ type: result });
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
			trackGiftLinkShared(posthog, gift.kind);
		}
	}

	async function copyCode(giftId: string) {
		const gift = giftById(giftId);
		if (!gift) {
			return;
		}
		await setStringAsync(gift.code);
		toast(C.ready.copied);
	}

	return {
		actions: {
			buy: (productId) => {
				// `buyGift` settles every store outcome itself; nothing is left to tell.
				buy(productId).catch(() => undefined);
			},
			...signer.actions,
			copyCode: (giftId) => {
				// A clipboard that refuses leaves the code on screen to copy by hand.
				copyCode(giftId).catch(() => undefined);
			},
			share: (giftId) => {
				// A share sheet that won't open leaves the link on screen.
				share(giftId).catch(() => undefined);
			},
			show: (giftId) => setPicked((open) => (open === giftId ? null : giftId)),
		},
		state: {
			card: giftCard(purchase, null, given, formatDay),
			care: signer.care,
			given: given && givenView(given, formatDay),
			offers: offersView(given ? offers : [], purchase, signer.checking, held),
			picked: giftCard(IDLE, picked, given, formatDay),
			sign: signer.view,
			status: statusLine(purchase),
		},
	};
}
