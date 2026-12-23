"use client";

import { Badge } from "@xolace/ui/components/badge";
import type { Route } from "next";
import Link from "next/link";
import { ListTable } from "@/features/credits/list-table";
import { EmptyState } from "@/features/flux/empty-state";
import {
	PageHeader,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";
import { useHourNow } from "@/features/shell/use-hour-now";
import { Reading } from "../queue/reading";
import { timeLeft } from "../queue/review-model";
import { type CaseRow, reasonLabel } from "./report-model";
import { useKitCases } from "./use-kit-cases";

/** `/kits/reports`: kits people reported, one line a kit (#1247). */
export function ReportsScreen() {
	const cases = useKitCases();
	const now = useHourNow();
	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>Reports</PageHeaderTitle>
				</PageHeaderHeading>
				<PageHeaderDescription>
					Kits people reported, one line for all the reports of a kit. A serious
					one is off the shelf already and is decided within 24 hours; the rest
					within 72.
				</PageHeaderDescription>
			</PageHeader>
			{cases === undefined ? <Reading>Reading the reports…</Reading> : null}
			{cases?.length === 0 ? (
				<EmptyState
					description="Nobody has reported a kit."
					pose="celebrate"
					title="Nothing to look at"
				/>
			) : null}
			{cases && cases.length > 0 ? (
				<CasesTable cases={cases} now={now} />
			) : null}
		</>
	);
}

/** Open cases in the server's order: serious ones first, then the least time left. */
export function CasesTable({
	cases,
	now,
}: {
	cases: readonly CaseRow[];
	now: number;
}) {
	return (
		<ListTable
			empty=""
			head={["Kit", "Reasons", "Reports", "Time left"]}
			rows={cases.map((row) => {
				const { overdue, text } = timeLeft(row.dueAt, now);
				return {
					cells: [
						<span className="flex flex-wrap items-center gap-2" key="kit">
							<Link
								className="text-ink underline-offset-4 hover:underline"
								href={`/kits/reports/${row.id}` as Route}
							>
								{row.name}
							</Link>
							{row.serious ? <Badge variant="coral">Serious</Badge> : null}
							{row.own ? <Badge variant="neutral">Yours</Badge> : null}
						</span>,
						row.reasons.map((reason) => reasonLabel({ reason })).join(", "),
						row.reports,
						overdue ? (
							<span className="text-coral-text" key="due">
								{text}
							</span>
						) : (
							text
						),
					],
					key: row.id,
				};
			})}
		/>
	);
}
