import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useAction } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { router } from "expo-router";
import { useState } from "react";
import { toast } from "@/components/shared/toast";
import { useSingleFlight } from "@/lib/use-single-flight";
import { KIT_SUBMIT } from "../submit/copy";
import { useHere } from "../use-here";
import { askParams, fixRefusalLine } from "./share-model";
import type { Answers } from "./use-send-link";
import type { ShareKit } from "./use-share-kit";

/**
 * Sends the fix of a delisted kit to the team, to have its link opened again
 * (#1247). It asks what a link asks (`use-send-link.ts`), and its words are
 * checked the same, which takes seconds: nothing that comes back opens or speaks
 * over another screen once they've left this one.
 */
export function useSendFix({ onAsk, onCrisis, onSent }: Answers) {
	const sendFix = useAction(api.kits.linkFix.send);
	const sending = useSingleFlight();
	const here = useHere();

	const send = (args: FunctionArgs<typeof api.kits.linkFix.send>) =>
		sending.run(async () => {
			try {
				const result = await sendFix(args);
				if (!here.current) {
					return;
				}
				if (result.ok) {
					toast(KIT_SUBMIT.sent);
					onSent();
				} else if (result.code === "ask") {
					onAsk(result.ask, args);
				} else if (result.code === "crisis") {
					onCrisis();
				} else {
					toast(fixRefusalLine(result.code), { variant: "warning" });
				}
			} catch (error) {
				captureException(error);
				if (here.current) {
					toast(KIT_SUBMIT.failed, { variant: "danger" });
				}
			}
		});

	return { busy: sending.busy, send };
}

/** The same from the kit's page: what's still to give or hear opens the sheet first. */
export function useFixKit(kitId: string | null): ShareKit {
	const [care, setCare] = useState(false);
	const { busy, send } = useSendFix({
		onAsk: (ask) =>
			router.push({
				params: { ...askParams(ask), fix: "1", kitId },
				pathname: "/kits/share",
			}),
		onCrisis: () => setCare(true),
		onSent: () => undefined,
	});

	return {
		busy,
		care,
		closeCare: () => setCare(false),
		send: () => {
			if (kitId) {
				send({ kitId });
			}
		},
	};
}
