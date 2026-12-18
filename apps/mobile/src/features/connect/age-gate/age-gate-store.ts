import { create } from "zustand";
import { sendRoute } from "@/lib/navigation-gate";
import type { AgeGateStep, AgeGateSurface } from "./age-gate-step";

export interface AgeGateRequest {
	proceed: () => void;
	step: AgeGateStep;
	surface: AgeGateSurface;
}

export const useAgeGateRequest = create<{ request: AgeGateRequest | null }>(
	() => ({ request: null })
);

export function openAgeGate(request: AgeGateRequest): void {
	useAgeGateRequest.setState({ request });
	// Through the gate: a refusal that lands while the app lock covers opens after unlock.
	sendRoute({ action: "push", href: "/age-gate" });
}

export function clearAgeGate(): void {
	useAgeGateRequest.setState({ request: null });
}
