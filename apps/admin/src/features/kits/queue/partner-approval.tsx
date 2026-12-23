import type { Review } from "./review-model";

/** When the partner approved a version's wording, and where that's kept (#1246). */
export function PartnerApproval({
	review: { credit, partnerApproval },
}: {
	review: Pick<Review, "credit" | "partnerApproval">;
}) {
	if (!partnerApproval) {
		return null;
	}
	const by = credit?.kind === "partner" ? credit.name : "the partner";
	return (
		<p>
			Wording approved in writing by {by} on {partnerApproval.approvedOn}. Kept
			at: <span className="break-words">{partnerApproval.keptAt}</span>
		</p>
	);
}
