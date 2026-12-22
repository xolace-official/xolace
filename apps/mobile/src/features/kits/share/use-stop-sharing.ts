import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { toast } from "@/components/shared/toast";
import { playSoftPress } from "@/lib/haptics";
import { useSingleFlight } from "@/lib/use-single-flight";
import { KIT_PAGE } from "../copy";
import { KIT_SHARE } from "./copy";

/** "Stop sharing", after its confirm: the link closes for good (#1240). */
export function useStopSharing() {
	const stop = useMutation(api.kits.share.stop);
	const stopping = useSingleFlight();
	return (kitId: string) =>
		stopping.run(async () => {
			try {
				const { ok } = await stop({ kitId });
				if (ok) {
					toast(KIT_SHARE.stop.done, { haptic: playSoftPress });
				} else {
					toast(KIT_PAGE.closed, { variant: "warning" });
				}
			} catch (error) {
				captureException(error);
				toast(KIT_SHARE.stop.failed, { variant: "danger" });
			}
		});
}
