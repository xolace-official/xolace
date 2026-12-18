import { useAuth } from "@clerk/expo";
import { api } from "@xolace/backend/api";
import { useAction, useQuery } from "convex/react";
import { useEffect, useReducer, useState } from "react";
import { toast } from "@/components/shared/toast";
import { creditPacksFrom, type PackForSale } from "./credit-packs";
import type { PackSurface } from "./pack-purchase";
import {
	claimDelay,
	IDLE,
	isBusy,
	isWaiting,
	type PackPurchase,
	PROCESSING_TIMEOUT_MS,
	packPurchase,
	targetFor,
} from "./pack-purchase-model";
import { PACK_SALE_COPY } from "./pack-sale-copy";
import { usePendingPacks } from "./pending-packs";
import { useRevenueCat } from "./revenuecat-context";

export interface PackSale {
	/** Buys a pack, claims it, and waits for its credits to arrive. */
	buy: (packId: string) => Promise<void>;
	/** None until the credits granted before are known: arrival needs them. */
	packs: readonly PackForSale[];
	purchase: PackPurchase;
}

/**
 * Selling credit packs (#968), for the "More talk time" sheet and "Plus &
 * credits" (#970): the store purchase, the claims after it, and waiting for
 * the caller's pack credits granted, ever, to reach what they were plus the
 * pack (never the balance, which a settling talk or a refill also moves).
 * Claims follow `claimDelay` until the pack arrives; a failed one is
 * silent, since the next claim or RevenueCat's webhook grants the same
 * purchase. A pack bought here and not yet landed is kept per user on the
 * device (`usePendingPacks`), so the other seller waits for it too.
 * `surface` goes on the purchase events (#1011).
 */
export function usePackSale(surface?: PackSurface): PackSale {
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
	// biome-ignore lint/correctness/useExhaustiveDependencies: purchase.step is a trigger: it re-reads `granted` after the store sheet closes.
	// biome-ignore lint/plugin/no-unreasoned-effect: feeds the server's granted credits into the purchase reducer, also when the store sheet closes.
	useEffect(() => {
		if (granted !== undefined) {
			dispatch({ total: granted, type: "granted" });
		}
	}, [granted, purchase.step]);

	// biome-ignore lint/plugin/no-unreasoned-effect: a timeout for a purchase stuck processing.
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
	// biome-ignore lint/plugin/no-unreasoned-effect: claims the pack from Convex on a backoff timer until it arrives.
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
		const pending = usePendingPacks.getState();
		const earlier = userId ? pending.outstanding(userId, granted) : undefined;
		const target = targetFor(granted, pack.credits, earlier);
		dispatch({ packId, type: "buy" });
		const result = await buyPack(pack.pkg, surface);
		if (result === "cancelled" || result === "failed") {
			dispatch({ type: result });
			if (result === "failed") {
				const { status } = PACK_SALE_COPY;
				toast(status.failed, {
					description: status.failedHint,
					variant: "danger",
				});
			}
			return;
		}
		if (userId) {
			pending.keep(userId, target);
		}
		setClaims(0);
		// Pending (not charged yet) waits the same way, reading "on its way".
		dispatch({ target, type: result });
	}

	return {
		buy,
		packs: (granted === undefined ? [] : packs).map(
			({ credits, id, minutes, price }) => ({ credits, id, minutes, price })
		),
		purchase,
	};
}
