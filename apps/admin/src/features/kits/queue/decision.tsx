import {
	Card,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import { ContentGoneCard } from "./content-gone-card";
import { DecisionCard } from "./decision-card";
import type { Decision as Decided, OpenReview } from "./review-model";

/** Why another admin decides; the server refuses this one too. */
function barred({
	own,
	rejectedIt,
}: Pick<OpenReview, "own" | "rejectedIt">): string | null {
	if (own) {
		return "You made or entered this kit, so another admin decides.";
	}
	return rejectedIt
		? "You rejected this kit, so another admin decides on the appeal."
		: null;
}

/** What this admin may do about a review that waits. */
export function Decision({
	entered = false,
	kind,
	onDecide,
	own,
	rejectedIt,
}: Pick<OpenReview, "own" | "rejectedIt"> & {
	/** An admin entered it, so there's no maker to tell (#1246). */
	entered?: boolean;
	kind: OpenReview["review"]["kind"];
	onDecide: (decision: Decided) => Promise<boolean>;
}) {
	const why = barred({ own, rejectedIt });
	if (why) {
		return (
			<Card size="sm">
				<CardHeader>
					<CardTitle>Decision</CardTitle>
					<CardDescription>{why}</CardDescription>
				</CardHeader>
			</Card>
		);
	}
	return kind === "content_gone" ? (
		<ContentGoneCard entered={entered} onDecide={onDecide} />
	) : (
		<DecisionCard
			entered={entered}
			linkOnly={kind === "link_fix"}
			onDecide={onDecide}
		/>
	);
}
