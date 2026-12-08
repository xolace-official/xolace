import type { Doc } from "../_generated/dataModel";

/**
 * The one absolute rule (#220 rule 4), shared by the Plus offer and the gift
 * offer (#1035): no offer while a safeguard is active. Read off the session
 * in play rather than a flag the client passes, so no call site can forget
 * to send it.
 */
export function safeguardActiveOn(
	latest: Doc<"sessions"> | undefined
): boolean {
	return (
		latest?.escalationTriggered === true ||
		latest?.safeguardLevel === "elevated" ||
		latest?.safeguardLevel === "crisis"
	);
}
