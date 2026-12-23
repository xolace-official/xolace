import {
	KIT_REVIEW_REASONS,
	type KitReviewReason,
} from "@xolace/backend/shared";
import { AppText } from "@/components/shared/app-text";

/** Why, as the team put it: the rule it's about, and the reviewer's own words. */
export function ReviewWhy({
	note,
	reason,
}: {
	note?: string;
	reason?: string;
}) {
	// A reason this build doesn't know shows only its note.
	const rule =
		reason && Object.hasOwn(KIT_REVIEW_REASONS, reason)
			? `${KIT_REVIEW_REASONS[reason as KitReviewReason]}.`
			: null;
	return (
		<>
			{rule ? <AppText variant="footnote">{rule}</AppText> : null}
			{note ? (
				<AppText italic variant="footnote">
					{`“${note}”`}
				</AppText>
			) : null}
		</>
	);
}
