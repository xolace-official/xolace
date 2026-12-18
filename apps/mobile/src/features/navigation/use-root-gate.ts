import { useState } from "react";
import { useOnUpdateHelp } from "@/features/app-update/use-update-help";
import { useOnCantReachHelp } from "@/features/launch/use-cant-reach-help";
import { type RootGate, type RootGateInput, rootGate } from "./root-gate";

/**
 * The root gate for this render. Crisis resources hold it only when they were opened from the
 * can't-reach message or "Update to continue", never when a link happens to resolve to the same path.
 */
export function useRootGate(
	input: Omit<RootGateInput, "readingHelp" | "readingUpdateHelp">
): RootGate {
	const onHelp = useOnCantReachHelp();
	const onUpdateHelp = useOnUpdateHelp();
	const [lastGate, setLastGate] = useState<RootGate>("loading");
	const gate = rootGate({
		...input,
		readingHelp: onHelp && lastGate === "(cant-reach)",
		readingUpdateHelp: onUpdateHelp && lastGate === "(update-required)",
	});
	// The previous render's gate, stored during render (it only ever holds the gate where it is,
	// so this settles in one extra render with the same result).
	if (gate !== lastGate) {
		setLastGate(gate);
	}
	return gate;
}
