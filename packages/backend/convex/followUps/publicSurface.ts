import type { Doc } from "../_generated/dataModel";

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
