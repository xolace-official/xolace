import { useEffect, useState } from "react";
import { Platform } from "react-native";
import Purchases, { INTRO_ELIGIBILITY_STATUS } from "react-native-purchases";

// Whether the user can still take this product's intro offer. iOS asks RevenueCat and
// only an explicit "eligible" counts (pending, unknown and failed all mean no). Android
// always answers "unknown", but Play only lists offers the user can take.
export function useIntroEligibility(productId: string | null): boolean {
	// The answer names its product, so a new product reads as not eligible until its own
	// answer arrives (one for the old product can't leak into a render of the new one).
	const [answer, setAnswer] = useState<{
		eligible: boolean;
		productId: string;
	} | null>(null);

	// biome-ignore lint/plugin/no-unreasoned-effect: asks the App Store whether this product's intro offer applies.
	useEffect(() => {
		if (Platform.OS !== "ios" || !productId) {
			return;
		}
		let cancelled = false;
		Purchases.checkTrialOrIntroductoryPriceEligibility([productId])
			.then((result) => {
				if (cancelled) {
					return;
				}
				setAnswer({
					eligible:
						result[productId]?.status ===
						INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE,
					productId,
				});
			})
			.catch((error) => {
				console.error("[RevenueCat] intro eligibility check failed:", error);
				if (!cancelled) {
					setAnswer({ eligible: false, productId });
				}
			});
		return () => {
			cancelled = true;
		};
	}, [productId]);

	if (Platform.OS !== "ios") {
		return true;
	}
	return answer !== null && answer.productId === productId && answer.eligible;
}
