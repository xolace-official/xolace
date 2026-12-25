import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "@/components/shared/toast";
import { useCantReachXolace } from "@/lib/connection/use-connection";
import { COPY } from "../copy";
import { CHAT_V1_MOUNTED } from "../mounted";

/**
 * The Read receipts switch, for Settings. Null until it is known, and while Chat v1 isn't on.
 * It is about what someone else sees, so it never looks saved before the server has it: a tap
 * holds the switch until then, and it can't be tapped while Xolace can't be reached.
 */
export function useReadReceipts() {
	const status = useQuery(api.chat.reads.status, CHAT_V1_MOUNTED ? {} : "skip");
	const settings = useQuery(
		api.chat.settings.get,
		CHAT_V1_MOUNTED && status?.live ? {} : "skip"
	);
	const save = useMutation(api.chat.settings.setReadReceipts);
	const cantReach = useCantReachXolace();
	const [picked, setPicked] = useState<boolean | null>(null);
	if (!settings) {
		return null;
	}
	return {
		disabled: cantReach || picked !== null,
		on: cantReach ? settings.readReceipts : (picked ?? settings.readReceipts),
		set: (on: boolean) => {
			setPicked(on);
			save({ on })
				.catch(() => {
					toast(COPY.settings.failed.title, {
						description: COPY.settings.failed.body,
						variant: "danger",
					});
				})
				.finally(() => setPicked(null));
		},
	};
}
