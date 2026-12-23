import { KIT_REVIEW_REASONS } from "@xolace/backend/shared";
import { Badge } from "@xolace/ui/components/badge";
import { formatDateTime } from "@/features/credits/format";
import { RulesLink } from "../rules/rules-link";
import { PartnerApproval } from "./partner-approval";
import { type Review, STATE_LABEL, STATE_VARIANT } from "./review-model";
import { ReviewTags } from "./review-tags";

/** A review as it's kept: what was decided, by whom, against which rules, and why. */
export function Decided({ review }: { review: Review }) {
	const { decidedAt, decidedBy, note, reason, rulesVersion, state } = review;
	return (
		<div className="flex flex-col gap-1.5">
			<div className="flex flex-wrap items-center gap-2">
				<Badge variant={STATE_VARIANT[state]}>{STATE_LABEL[state]}</Badge>
				<ReviewTags appeal={review.appeal} kind={review.kind} />
			</div>
			<p className="type-small text-ink-muted">
				{review.kind === "content_gone" ? "Opened by itself" : "Sent"}{" "}
				{formatDateTime(review.submittedAt)}
			</p>
			{decidedAt === undefined ? null : (
				<p className="type-small text-ink-muted">
					Decided {formatDateTime(decidedAt)} by <code>{decidedBy}</code>
					{rulesVersion === undefined ? null : (
						<>
							,{" "}
							<RulesLink version={rulesVersion}>
								rules version {rulesVersion}
							</RulesLink>
						</>
					)}
				</p>
			)}
			<PartnerApproval review={review} />
			{reason ? <p>{KIT_REVIEW_REASONS[reason]}</p> : null}
			{note ? <p className="whitespace-pre-wrap">“{note}”</p> : null}
			{review.appeal?.note ? (
				<p className="whitespace-pre-wrap">
					<span className="text-ink-muted">Its maker wrote: </span>“
					{review.appeal.note}”
				</p>
			) : null}
		</div>
	);
}
