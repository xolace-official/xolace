import { useAuth } from "@clerk/expo";
import { api } from "@xolace/backend/api";
import { useAction, useQuery } from "convex/react";
import { router } from "expo-router";
import { useEffect, useReducer, useState } from "react";
import { toast } from "@/components/shared/toast";
import { creditPacksFrom } from "@/features/purchases/credit-packs";
import { useRevenueCat } from "@/features/purchases/revenuecat-context";
import { usePaywall } from "@/features/purchases/use-paywall";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { useCredits } from "@/lib/credits/use-credits";
import { talkCredits } from "@/lib/talk/talk-time";
import { useCompanionName } from "@/lib/talk/use-companion-name";
import { useTalkStyle } from "@/lib/talk/use-talk-style";
import { TALK_COPY } from "./copy";
import {
	claimDelay,
	IDLE,
	isBusy,
	isWaiting,
	outstandingAfter,
	PROCESSING_TIMEOUT_MS,
	packPurchase,
	targetFor,
} from "./sheets/pack-purchase-model";
import type { TalkSheets } from "./talk-sheets-data";

/**
 * Credit packs on the "More talk time" sheet (#968): the store purchase,
 * the claims after it, and waiting for the caller's pack credits granted,
 * ever, to reach what they were plus the pack (never the balance, which a
 * settling talk or a refill also moves). Claims follow `claimDelay` until
 * the pack arrives; a failed one is silent, since the next claim or
 * RevenueCat's webhook grants the same purchase.
 */
/**
 * A bought pack's target, per signed-in user, until its credits land. It
 * outlives the sheet (whose state goes when it closes), so a pack bought
 * after reopening still waits for the earlier one. In memory only.
 */
const outstanding = new Map<string, number>();

function usePackSale() {
	const { userId } = useAuth();
	const { offerings, buyPack } = useRevenueCat();
	const claim = useAction(api.credits.packs.claim);
	const granted = useQuery(api.credits.packs.bought, {})?.credits;
	const [purchase, dispatch] = useReducer(packPurchase, IDLE);
	const [claims, setClaims] = useState(0);
	const packs = creditPacksFrom(offerings);
	const processing = purchase.step === "processing";
	const waiting = isWaiting(purchase);

	// Also on the step: the credits may have landed while the store sheet was up.
	useEffect(() => {
		if (granted !== undefined) {
			dispatch({ total: granted, type: "granted" });
		}
	}, [granted, purchase.step]);

	useEffect(() => {
		if (!processing) {
			return;
		}
		const id = setTimeout(
			() => dispatch({ type: "timeout" }),
			PROCESSING_TIMEOUT_MS
		);
		return () => clearTimeout(id);
	}, [processing]);

	// Claim until the pack arrives: at once, then a few retries further apart.
	useEffect(() => {
		const delay = waiting ? claimDelay(claims) : null;
		if (delay === null) {
			return;
		}
		const id = setTimeout(() => {
			setClaims((made) => made + 1);
			claim({}).catch(() => {
				// The next claim, or the webhook, grants it instead.
			});
		}, delay);
		return () => clearTimeout(id);
	}, [waiting, claims, claim]);

	async function buy(packId: string) {
		const pack = packs.find((p) => p.id === packId);
		// Not knowing what was granted before, arrival can't be told apart.
		if (!pack || granted === undefined || isBusy(purchase)) {
			return;
		}
		const earlier = userId
			? outstandingAfter(outstanding.get(userId), granted)
			: undefined;
		const target = targetFor(granted, pack.credits, earlier);
		dispatch({ packId, type: "buy" });
		const result = await buyPack(pack.pkg);
		if (result !== "bought") {
			dispatch({ type: result });
			if (result === "failed") {
				const { status } = TALK_COPY.more;
				toast(status.failed, {
					description: status.failedHint,
					variant: "danger",
				});
			}
			return;
		}
		if (userId) {
			outstanding.set(userId, target);
		}
		setClaims(0);
		dispatch({ target, type: "bought" });
	}

	return {
		buy,
		// None until what was granted before is known: arrival needs it.
		packs: (granted === undefined ? [] : packs).map(
			({ credits, id, minutes, price }) => ({
				credits,
				id,
				minutes,
				price,
			})
		),
		purchase,
	};
}

export function useTalkSheetsData(): TalkSheets {
	const style = useTalkStyle();
	const plus = usePlusEntitlement().status;
	const credits = useCredits();
	const sale = usePackSale();
	return {
		actions: {
			buyPack: sale.buy,
			openPlus() {
				router.back();
				usePaywall.getState().open("more_talk_time");
			},
			setDirectness: style.setDirectness,
			setPace: style.setPace,
		},
		state: {
			credits: talkCredits(credits),
			directness: style.directness,
			name: useCompanionName(),
			pace: style.pace,
			packs: sale.packs,
			plus,
			purchase: sale.purchase,
		},
	};
}
