import { Badge } from "@xolace/ui/components/badge";
import type { Route } from "next";
import Link from "next/link";

import { formatDateTime } from "@/features/credits/format";
import { ListTable } from "@/features/credits/list-table";
import { formatAge } from "@/features/feedback/labels";

import {
	ACTION_LABEL,
	type EscalationRow,
	formatConfidence,
	REVIEW_LABEL,
	REVIEW_VARIANT,
	SOURCE_LABEL,
	TRIGGER_LABEL,
} from "./labels";

/**
 * Escalation events in a table (#992): the trigger (a link to the event),
 * where it was raised, the confidence, what the app did, age, review state.
 */
export function EscalationTable({
	rows,
	now,
}: {
	rows: readonly EscalationRow[];
	/** Taken once per mount, for the age. */
	now: number;
}) {
	return (
		<ListTable
			empty=""
			head={["Trigger", "From", "Confidence", "App did", "Age", "Review"]}
			rows={rows.map((row) => ({
				cells: [
					<Link
						className="text-ink underline-offset-4 hover:underline"
						href={`/escalations/${row._id}` as Route}
						key="trigger"
					>
						{TRIGGER_LABEL[row.triggerType]}
					</Link>,
					SOURCE_LABEL[row.source],
					formatConfidence(row.triggerConfidence),
					ACTION_LABEL[row.actionTaken],
					<time
						dateTime={new Date(row.createdAt).toISOString()}
						key="age"
						title={formatDateTime(row.createdAt)}
					>
						{formatAge(row.createdAt, now)}
					</time>,
					<Badge key="review" variant={REVIEW_VARIANT[row.review]}>
						{REVIEW_LABEL[row.review]}
					</Badge>,
				],
				key: row._id,
			}))}
		/>
	);
}
