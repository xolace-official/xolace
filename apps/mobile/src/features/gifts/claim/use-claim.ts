import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useRevenueCat } from "@/features/purchases/revenuecat-context";
import { useReach } from "@/lib/connection/use-connection";
import { useClaimOfflineMessage } from "@/lib/connection/use-offline-claim";
import type { Claim } from "./claim-data";
import { claimView } from "./claim-model";
import { type ClaimStep, plusMonthStep, stepOf } from "./claim-step";

/**
 * The claim sheet for one code (#1025): looks the gift up once Xolace can
 * be reached, then claims it on the recipient's tap. Both count as a try
 * against the server's rate limit, so the lookup runs once per sheet (and
 * again only on "Try again"). The sheet says itself when claiming needs a
 * connection, so the root banner steps aside. The server tells PostHog
 * about claims and refusals itself (`convex/gifts/analytics.ts`).
 *
 * A month of Xolace+ starts after the claim, once RevenueCat grants it
 * (#1028): the sheet watches how that goes, then reads the customer from
 * RevenueCat again so the app sees Plus without waiting. It reads it again
 * too when it opens on a month already started.
 */
export function useClaim(code: string): Claim {
	const router = useRouter();
	const reach = useReach();
	useClaimOfflineMessage();
	const preview = useMutation(api.gifts.claim.preview);
	const claimGift = useMutation(api.gifts.claim.claim);
	const { refreshCustomerInfo } = useRevenueCat();
	const [answered, setAnswered] = useState<ClaimStep>({ step: "looking" });
	const plusMonth = useQuery(
		api.gifts.claim.plusMonth,
		answered.step === "starting" ? { code } : "skip"
	);
	const step = plusMonthStep(answered, plusMonth);
	// A month of Xolace+ shown as theirs, whether it started while the sheet
	// watched or before it opened (claimed, then the sheet closed and opened
	// again): the app's Plus comes from RevenueCat. Never a waiting month.
	const started = step.step === "claimed" && step.gift.kind === "plus_month";

	// biome-ignore lint/plugin/no-unreasoned-effect: refreshes RevenueCat's customer info once a claim starts.
	useEffect(() => {
		if (started) {
			refreshCustomerInfo().catch(() => undefined);
		}
	}, [started, refreshCustomerInfo]);
	/** Each lookup ("Try again" starts the next); the newest one's answer counts. */
	const [attempt, setAttempt] = useState(0);
	const asked = useRef(-1);
	const looking = step.step === "looking" && reach === "reachable";

	// Asked once per attempt, and its answer kept even if the connection
	// flickers on the way: each lookup costs a try against the rate limit.
	// biome-ignore lint/plugin/no-unreasoned-effect: asks Convex what the code holds, once per attempt.
	useEffect(() => {
		if (!looking || asked.current === attempt) {
			return;
		}
		asked.current = attempt;
		const lookUp = async () => {
			try {
				const outcome = await preview({ code });
				if (asked.current === attempt) {
					setAnswered(stepOf(outcome));
				}
			} catch {
				if (asked.current === attempt) {
					setAnswered({ step: "failed" });
				}
			}
		};
		lookUp().catch(() => undefined);
	}, [looking, attempt, code, preview]);

	async function claim() {
		if (
			!(step.step === "found" || step.step === "stalled") ||
			reach !== "reachable"
		) {
			return;
		}
		setAnswered({
			gift: step.gift,
			step: "claiming",
			...(step.step === "found" && step.waits && { waits: true }),
		});
		try {
			setAnswered(stepOf(await claimGift({ code })));
		} catch {
			setAnswered({ step: "failed" });
		}
	}

	return {
		actions: {
			claim: () => {
				// `claim` settles every outcome into a step itself.
				claim().catch(() => undefined);
			},
			close: () => router.back(),
			retry: () => {
				setAttempt((made) => made + 1);
				setAnswered({ step: "looking" });
			},
		},
		state: { view: claimView(step, reach) },
	};
}
