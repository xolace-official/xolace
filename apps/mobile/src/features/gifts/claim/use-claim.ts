import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useReach } from "@/lib/connection/use-connection";
import { useClaimOfflineMessage } from "@/lib/connection/use-offline-claim";
import type { Claim } from "./claim-data";
import { type ClaimStep, claimView, stepOf } from "./claim-model";

/**
 * The claim sheet for one code (#1025): looks the gift up once Xolace can
 * be reached, then claims it on the recipient's tap. Both count as a try
 * against the server's rate limit, so the lookup runs once per sheet (and
 * again only on "Try again"). The sheet says itself when claiming needs a
 * connection, so the root banner steps aside. The server tells PostHog
 * about claims and refusals itself (`convex/gifts/analytics.ts`).
 */
export function useClaim(code: string): Claim {
	const router = useRouter();
	const reach = useReach();
	useClaimOfflineMessage();
	const preview = useMutation(api.gifts.claim.preview);
	const claimGift = useMutation(api.gifts.claim.claim);
	const [step, setStep] = useState<ClaimStep>({ step: "looking" });
	const looking = step.step === "looking" && reach === "reachable";

	useEffect(() => {
		if (!looking) {
			return;
		}
		let live = true;
		const lookUp = async () => {
			try {
				const outcome = await preview({ code });
				if (live) {
					setStep(stepOf(outcome));
				}
			} catch {
				if (live) {
					setStep({ step: "failed" });
				}
			}
		};
		lookUp().catch(() => undefined);
		return () => {
			live = false;
		};
	}, [looking, code, preview]);

	async function claim() {
		if (step.step !== "found" || reach !== "reachable") {
			return;
		}
		setStep({ gift: step.gift, step: "claiming" });
		try {
			setStep(stepOf(await claimGift({ code })));
		} catch {
			setStep({ step: "failed" });
		}
	}

	return {
		actions: {
			claim: () => {
				// `claim` settles every outcome into a step itself.
				claim().catch(() => undefined);
			},
			close: () => router.back(),
			retry: () => setStep({ step: "looking" }),
		},
		state: { view: claimView(step, reach) },
	};
}
