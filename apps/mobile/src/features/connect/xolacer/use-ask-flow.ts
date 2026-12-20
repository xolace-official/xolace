import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation } from "convex/react";
import { useRouter } from "expo-router";
import { useState } from "react";
import { toast } from "@/components/shared/toast";
import { posthog } from "@/config/posthog";
import { playSoftPress } from "@/lib/haptics";
import { useMarkToolUsed } from "@/lib/tool-use/use-mark-tool-used";
import { useSingleFlight } from "@/lib/use-single-flight";
import { useAppStore } from "@/store/store";
import { CLIENT_VERSION, useAgeGate } from "../age-gate/use-age-gate";
import { chatLimitError, declineCooldownNote } from "../chat-rules";
import { PROFILE } from "./copy";

const PENDING_CAP = 2;
const SEEKER_OPEN_CAP = 3;

/** The toast for a refused request: the limit it hit, else "not taking". */
function limitNote(
	data: ReturnType<typeof chatLimitError>,
	displayName: string
): string {
	switch (data?.code) {
		case "decline_cooldown":
			if (data.until) {
				return declineCooldownNote(displayName, data.until);
			}
			break;
		case "pending_request_limit":
			return PROFILE.toast.pendingLimit(data.max ?? PENDING_CAP);
		case "open_conversation_limit":
			return PROFILE.toast.openLimit(data.max ?? SEEKER_OPEN_CAP);
		default:
			break;
	}
	return PROFILE.toast.notTaking(displayName);
}

export type PrimerMode = "gate" | "reference" | null;

export function useAskFlow({
	xolacerProfileId,
	displayName,
	stepId,
}: {
	xolacerProfileId: Id<"emotional_profiles">;
	displayName: string;
	stepId?: Id<"path_steps">;
}) {
	const router = useRouter();
	const requestConversation = useMutation(api.xolacerChat.requestConversation);
	const completeStep = useMutation(api.paths.completeStep);
	const markToolUsed = useMarkToolUsed();
	const primerSeen = useAppStore((s) => s.xolacerPrimerSeen);
	const setPrimerSeen = useAppStore((s) => s.setXolacerPrimerSeen);
	const [primerMode, setPrimerMode] = useState<PrimerMode>(null);
	const ageGate = useAgeGate();
	const sending = useSingleFlight();

	const openThread = (conversationId: string) =>
		router.replace(`/chat/${conversationId}`);

	// Fire and forget: a step that fails to complete doesn't block the thread.
	const completeStepQuietly = (id: NonNullable<typeof stepId>) => {
		completeStep({ stepId: id }).catch(() => undefined);
	};

	const sendRequest = (fromGate: boolean) => {
		sending.run(() =>
			requestConversation({ clientVersion: CLIENT_VERSION, xolacerProfileId })
				.then((conversationId) => {
					if (fromGate) {
						setPrimerSeen(true);
						posthog.capture("xolacer_primer_resolved", { outcome: "sent" });
					}
					setPrimerMode(null);
					if (stepId) {
						completeStepQuietly(stepId);
					}
					// Request sent: the tool that opened this Xolacer (if one did) was used.
					markToolUsed({ kind: "xolacer" }, "xolacer_requested");
					openThread(conversationId);
				})
				.catch((error: unknown) => {
					if (ageGate.handleRefusal(error, () => sendRequest(fromGate))) {
						setPrimerMode(null);
						return;
					}
					toast(limitNote(chatLimitError(error), displayName), {
						variant: "warning",
					});
				})
		);
	};

	const handleAsk = () => {
		playSoftPress();
		ageGate.guard(() => {
			if (primerSeen) {
				sendRequest(false);
				return;
			}
			posthog.capture("xolacer_primer_shown");
			setPrimerMode("gate");
		});
	};

	const handlePrimerConfirm = () => {
		playSoftPress();
		sendRequest(true);
	};

	const handlePrimerClose = () => {
		if (sending.isBusy()) {
			return;
		}
		if (primerMode === "gate") {
			posthog.capture("xolacer_primer_resolved", { outcome: "dismissed" });
		}
		setPrimerMode(null);
	};

	const openPrimerReference = () => {
		playSoftPress();
		setPrimerMode("reference");
	};

	return {
		handleAsk,
		handlePrimerClose,
		handlePrimerConfirm,
		openPrimerReference,
		openThread,
		primerMode,
		sending: sending.busy,
	};
}
