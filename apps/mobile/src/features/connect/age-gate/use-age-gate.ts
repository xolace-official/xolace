import { api } from "@xolace/backend/api";
import Constants from "expo-constants";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import {
	type AgeGateStep,
	type AgeGateSurface,
	stepForError,
	stepForStatus,
} from "./age-gate-step";
import { openAgeGate } from "./age-gate-store";

export const CLIENT_VERSION = Constants.expoConfig?.version ?? "0.0.0";

export function useAgeGate(surface: AgeGateSurface = "xolacer_chat") {
	const status = useStableQuery(api.age.declarations.status, {
		now: useQueryNow(HOUR_MS),
	})?.status;

	const open = (step: AgeGateStep, proceed: () => void) =>
		openAgeGate({ proceed, step, surface });

	const guard = (proceed: () => void) => {
		const step = stepForStatus(status);
		if (step) {
			open(step, proceed);
		} else {
			proceed();
		}
	};

	const handleRefusal = (error: unknown, retry: () => void) => {
		const step = stepForError(error);
		if (step) {
			open(step, retry);
		}
		return step !== null;
	};

	return { guard, handleRefusal };
}
