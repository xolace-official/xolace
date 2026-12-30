import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { router, useNavigation } from "expo-router";
import { useEffect, useState } from "react";
import { goBack } from "@/components/shared/back-button";
import { toast } from "@/components/shared/toast";
import { onceInFront } from "@/lib/age-ask";
import { playSoftPress } from "@/lib/haptics";
import type { AgeSheetScreenData } from "./age-gate-data";
import {
	AGE_PROMPT_VERSIONS,
	type AgeGateStep,
	stepForStatus,
} from "./age-gate-step";
import { clearAgeGate, useAgeGateRequest } from "./age-gate-store";
import { AGE } from "./copy";
import { CLIENT_VERSION } from "./use-age-gate";

const PLATFORM = process.env.EXPO_OS === "android" ? "android" : "ios";

export function useAgeSheet(): AgeSheetScreenData {
	const navigation = useNavigation();
	const [request] = useState(() => useAgeGateRequest.getState().request);
	const declare = useMutation(api.age.declarations.declare);
	const [step, setStep] = useState<AgeGateStep>(request?.step ?? "ask");
	const [dateOfBirth, setDateOfBirth] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const surface = request?.surface ?? "xolacer_chat";

	// biome-ignore lint/plugin/no-unreasoned-effect: clears the age-gate request (zustand store) when the sheet unmounts.
	useEffect(() => clearAgeGate, []);

	const submit = () => {
		if (!dateOfBirth || saving) {
			return;
		}
		playSoftPress();
		setSaving(true);
		declare({
			appVersion: CLIENT_VERSION,
			dateOfBirth,
			platform: PLATFORM,
			promptVersion: AGE_PROMPT_VERSIONS[surface],
			surface,
		})
			.then((result) => {
				const next = stepForStatus(result.status);
				if (next) {
					setStep(next);
					return;
				}
				const proceed = request?.proceed;
				clearAgeGate();
				onceInFront(navigation, () => {
					goBack();
					proceed?.();
				});
			})
			.catch(() => toast(AGE.failed, { variant: "danger" }))
			.finally(() => setSaving(false));
	};

	return {
		actions: {
			close: goBack,
			decline: () => setStep("declined"),
			go: (href) => {
				goBack();
				router.push(href);
			},
			setDateOfBirth,
			submit,
		},
		state: { dateOfBirth, saving, step, surface },
	};
}
