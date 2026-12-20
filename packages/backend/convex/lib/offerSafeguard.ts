import type { Doc } from "../_generated/dataModel";

export function safeguardActiveOn(
	latest: Doc<"sessions"> | undefined
): boolean {
	return (
		latest?.escalationTriggered === true ||
		latest?.safeguardLevel === "elevated" ||
		latest?.safeguardLevel === "crisis"
	);
}
