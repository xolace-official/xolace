import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { toast } from "@/components/shared/toast";
import { playSoftPress } from "@/lib/haptics";
import { useSingleFlight } from "@/lib/use-single-flight";
import { KIT_PAGE } from "../copy";
import { KIT_SHARE } from "./copy";

/**
 * "Stop sharing", after its confirm: the link closes for good (#1240). On a kit
 * that's on the shelf it's "Take it off the shelf", the link with it (#1246).
 */
export function useStopSharing() {
	const stop = useMutation(api.kits.share.stop);
	const stopping = useSingleFlight();
	return (kitId: string, from: "link" | "shelf") =>
		stopping.run(async () => {
			const copy = from === "shelf" ? KIT_SHARE.offShelf : KIT_SHARE.stop;
			const which = from === "shelf" ? { kitId, offShelf: true } : { kitId };
			try {
				const { ok } = await stop(which);
				if (ok) {
					toast(copy.done, { haptic: playSoftPress });
				} else {
					toast(KIT_PAGE.closed, { variant: "warning" });
				}
			} catch (error) {
				captureException(error);
				toast(copy.failed, { variant: "danger" });
			}
		});
}
