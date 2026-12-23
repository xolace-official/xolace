import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { toast } from "@/components/shared/toast";
import { playSoftPress } from "@/lib/haptics";
import { useSingleFlight } from "@/lib/use-single-flight";
import { KIT_SUBMIT } from "./submit/copy";

/** "Take it back": out of review, to change it or keep it (#1244). */
export function useTakeBack() {
	const takeBack = useMutation(api.kits.review.takeBack);
	const taking = useSingleFlight();
	return {
		busy: taking.busy,
		takeBack: (kitId: string) =>
			taking.run(async () => {
				try {
					// `closed`: decided meanwhile, which the page shows by itself.
					const { ok } = await takeBack({ kitId });
					if (ok) {
						toast(KIT_SUBMIT.review.takeBackDone, { haptic: playSoftPress });
					}
				} catch (error) {
					captureException(error);
					toast(KIT_SUBMIT.review.takeBackFailed, { variant: "danger" });
				}
			}),
	};
}
