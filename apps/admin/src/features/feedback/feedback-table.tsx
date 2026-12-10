import { Badge } from "@xolace/ui/components/badge";
import type { Route } from "next";
import Link from "next/link";

import { formatDateTime } from "@/features/credits/format";
import { ListTable } from "@/features/credits/list-table";

import {
	type FeedbackRow,
	formatAge,
	KIND_LABEL,
	KIND_VARIANT,
	STATUS_LABEL,
	STATUS_VARIANT,
} from "./labels";

/**
 * Product feedback in a table (#1066): kind, the first line of the text
 * (a link to the item), the screen, platform and version, age, status.
 */
export function FeedbackTable({
	rows,
	empty,
	now,
}: {
	rows: readonly FeedbackRow[];
	empty: string;
	/** Taken once per mount, for the age. */
	now: number;
}) {
	return (
		<ListTable
			empty={empty}
			head={["Kind", "Feedback", "Screen", "App", "Age", "Status"]}
			rows={rows.map((row) => ({
				cells: [
					<Badge key="kind" variant={KIND_VARIANT[row.kind]}>
						{KIND_LABEL[row.kind]}
					</Badge>,
					<Link
						className="line-clamp-2 max-w-md text-ink underline-offset-4 hover:underline"
						href={`/feedback/${row._id}` as Route}
						key="text"
					>
						{row.firstLine || (
							<span className="text-ink-muted">
								{row.kind === "flag" ? "A flagged chat message" : "No words"}
							</span>
						)}
					</Link>,
					<code key="screen">{row.route}</code>,
					`${row.platform} ${row.appVersion}`,
					<time
						dateTime={new Date(row.createdAt).toISOString()}
						key="age"
						title={formatDateTime(row.createdAt)}
					>
						{formatAge(row.createdAt, now)}
					</time>,
					<Badge key="status" variant={STATUS_VARIANT[row.status]}>
						{STATUS_LABEL[row.status]}
					</Badge>,
				],
				key: row._id,
			}))}
		/>
	);
}
