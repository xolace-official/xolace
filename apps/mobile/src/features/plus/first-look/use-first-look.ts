import { usePostHog } from "posthog-react-native";
import { useEffect, useRef, useState } from "react";
import {
	INTAKE_PLUS_SURFACE,
	trackPlusContinuedFree,
	trackPlusPlanPicked,
	trackPlusPurchased,
	trackPlusRowOpened,
	trackPlusShown,
	trackTalkDemoOpened,
} from "@/features/plus/first-look/analytics";
import type { PlanId } from "@/features/purchases/plans";
import { defaultPlan, startsTrial } from "@/features/purchases/plans";
import { useRevenueCat } from "@/features/purchases/revenuecat-context";
import { usePlans } from "@/features/purchases/use-plans";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { useSingleFlight } from "@/lib/use-single-flight";
import { FIRST_LOOK, type RowId } from "./copy";
import type { FirstLookValue } from "./first-look-data";
import { saidWords } from "./first-look-model";

/** How someone left the first look: bought Plus, went on free, or already had it. */
export type FirstLookOutcome = "purchased" | "dismissed" | "entitled";

export interface FirstLookStepProps {
	answer: string;
	busy: boolean;
	onExit: (outcome: FirstLookOutcome) => void;
	onSafetyExit: (outcome?: "purchased") => void;
	onStoreCall: (active: boolean) => void;
}

interface Demo {
	label: string;
	onClose: () => void;
	onKeepTalking: () => void;
	onSafety: () => void;
	open: boolean;
}

export function useFirstLook({
	answer,
	busy,
	onExit,
	onSafetyExit,
	onStoreCall,
}: FirstLookStepProps): FirstLookValue & { demo: Demo } {
	const posthog = usePostHog();
	const { status, isPlus } = usePlusEntitlement();
	const { restorePurchases } = useRevenueCat();
	const { isLoading, plans, purchase, refreshOfferings, unavailable } =
		usePlans();
	const [picked, setPicked] = useState<PlanId | null>(null);
	const purchasing = useSingleFlight();
	const buying = purchasing.busy;
	const [restoring, setRestoring] = useState(false);
	const [retrying, setRetrying] = useState(false);
	const [demoOpen, setDemoOpen] = useState(false);
	const plan = picked ?? defaultPlan(plans);
	const demoSafety = useRef<boolean>(false);
	const settled = useRef<boolean>(false);
	const purchased = useRef<boolean>(false);
	const shown = useRef<boolean>(false);

	// biome-ignore lint/plugin/no-unreasoned-effect: leaves once RevenueCat reports Plus, and tells PostHog the first look was shown.
	useEffect(() => {
		if (status === "loading") {
			return;
		}
		if (isPlus && !settled.current && !demoOpen && !buying) {
			settled.current = true;
			onExit("entitled");
			return;
		}
		if (!(isPlus || shown.current)) {
			shown.current = true;
			trackPlusShown(posthog);
		}
	}, [buying, demoOpen, isPlus, status, onExit, posthog]);

	const buy = async () => {
		const { pkg } = plans[plan];
		if (!pkg || isPlus) {
			return;
		}
		const trial = startsTrial(plan, plans);
		await purchasing.run(() => {
			onStoreCall(true);
			return purchase(pkg, INTAKE_PLUS_SURFACE)
				.then((ok) => {
					if (!ok) {
						return;
					}
					trackPlusPurchased(posthog, plan, trial);
					purchased.current = true;
					settled.current = true;
					if (demoSafety.current) {
						setDemoOpen(true);
					} else {
						onExit("purchased");
					}
				})
				.finally(() => {
					onStoreCall(false);
					if (demoSafety.current && !settled.current) {
						setDemoOpen(true);
					}
				});
		});
	};

	const restore = async () => {
		if (restoring || buying) {
			return;
		}
		setRestoring(true);
		onStoreCall(true);
		try {
			await restorePurchases();
		} finally {
			setRestoring(false);
			onStoreCall(false);
		}
	};

	const retry = async () => {
		setRetrying(true);
		try {
			await refreshOfferings();
		} finally {
			setRetrying(false);
		}
	};

	return {
		actions: {
			buy: () => {
				buy();
			},
			continueFree: () => {
				settled.current = true;
				trackPlusContinuedFree(posthog, shown.current);
				onExit("dismissed");
			},
			pick: (next) => {
				if (next !== plan) {
					trackPlusPlanPicked(posthog, next);
				}
				setPicked(next);
			},
			restore: () => {
				restore();
			},
			retry: () => {
				retry();
			},
			rowOpened: (row: RowId) => trackPlusRowOpened(posthog, row),
			tryTalk: busy
				? undefined
				: () => {
						trackTalkDemoOpened(posthog);
						setDemoOpen(true);
					},
		},
		demo: {
			label: FIRST_LOOK.keepTalking,
			onClose: () => {
				setDemoOpen(false);
				if (demoSafety.current) {
					settled.current = true;
					onSafetyExit(purchased.current ? "purchased" : undefined);
				}
			},
			onKeepTalking: () => {
				setDemoOpen(false);
				buy();
			},
			onSafety: () => {
				demoSafety.current = true;
				if (!(settled.current || purchasing.isBusy())) {
					setDemoOpen(true);
				}
			},
			open: demoOpen,
		},
		state: {
			busy,
			buying,
			owned: isPlus,
			plan,
			plans,
			restoring,
			retrying: retrying || isLoading,
			said: saidWords(answer),
			unavailable,
		},
	};
}
