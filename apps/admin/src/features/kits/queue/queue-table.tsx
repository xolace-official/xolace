import { Badge } from "@xolace/ui/components/badge";
import type { Route } from "next";
import Link from "next/link";
import { formatDateTime } from "@/features/credits/format";
import { ListTable } from "@/features/credits/list-table";
import { makerLine } from "../shelf-model";
import { type QueueRow, timeLeft } from "./review-model";
import { ReviewTags } from "./review-tags";

/** Kits waiting, in the server's order: the least time left first. */
export function QueueTable({
	now,
	rows,
}: {
	now: number;
	rows: readonly QueueRow[];
}) {
	return (
		<ListTable
			empty=""
			head={["Kit", "Maker", "Time left", "Sent"]}
			rows={rows.map((row) => {
				const { overdue, text } = timeLeft(row.dueAt, now);
				return {
					cells: [
						<span className="flex flex-wrap items-center gap-2" key="kit">
							<Link
								className="text-ink underline-offset-4 hover:underline"
								href={`/kits/queue/${row.id}` as Route}
							>
								{row.name}
							</Link>
							<ReviewTags appeal={row.appeal} kind={row.kind} />
							{row.own ? <Badge variant="neutral">Yours</Badge> : null}
							{row.rejectedIt ? (
								<Badge variant="neutral">You rejected it</Badge>
							) : null}
						</span>,
						makerLine(row),
						overdue ? (
							<span className="text-coral-text" key="due">
								{text}
							</span>
						) : (
							text
						),
						formatDateTime(row.submittedAt),
					],
					key: row.id,
				};
			})}
		/>
	);
}
