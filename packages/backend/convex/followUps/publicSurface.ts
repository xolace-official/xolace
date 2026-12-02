import type { Doc } from "../_generated/dataModel";

/**
 * May a public surface (a widget, the lock screen, a notification preview)
 * show this follow-up's card text? ADR 0005, exception 1: not when the card is
 * acute, derived from an escalation, or names a compounding domain. Those get
 * presence-only copy instead. The one check for every public surface, so the
 * widget snapshot and the push nudge can't drift apart.
 *
 * Telegram keeps its stricter bar (never the card text, outside the tap to
 * reveal) and doesn't ask this.
 */
export function cardTextIsPublic(
	card: Pick<
		Doc<"follow_up_cards">,
		"compoundingDomain" | "escalationDerived" | "tier"
	>
): boolean {
	return (
		card.tier !== "acute" && !card.escalationDerived && !card.compoundingDomain
	);
}
