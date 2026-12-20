import type { Doc } from "../_generated/dataModel";

type PoolabilityInputs = Pick<
	Doc<"sessions">,
	"kept" | "contributedReflection" | "safeguardLevel"
>;

export function isPoolable(s: PoolabilityInputs): boolean {
	return (
		s.kept === true &&
		s.contributedReflection === true &&
		s.safeguardLevel !== "crisis"
	);
}

export function isFollowUpPoolable(r: {
	shareRequested: boolean;
	reflectionText?: string;
	tier: Doc<"follow_up_cards">["tier"];
	escalationDerived: boolean;
	safeguardLevel: Doc<"sessions">["safeguardLevel"];
}): boolean {
	return (
		r.shareRequested &&
		!!r.reflectionText &&
		r.tier !== "acute" &&
		!r.escalationDerived &&
		r.safeguardLevel !== "crisis"
	);
}
