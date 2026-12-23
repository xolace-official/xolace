"use client";

import { api } from "@xolace/backend/api";
import { Badge } from "@xolace/ui/components/badge";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import { useConvexAuth, useQuery } from "convex/react";
import type { Route } from "next";
import Link from "next/link";
import { formatDateTime } from "@/features/credits/format";
import { EmptyState } from "@/features/flux/empty-state";
import { useHourNow } from "@/features/shell/use-hour-now";
import { KitHeader } from "../kit-header";
import { KitVersion } from "../queue/kit-version";
import { MakerCard } from "../queue/maker-card";
import { Reading } from "../queue/reading";
import { timeLeft } from "../queue/review-model";
import { ReportDecision } from "./report-decision";
import {
	CASE_LABEL,
	CASE_VARIANT,
	type OpenCase,
	reportedBy,
} from "./report-model";
import { ReportRow } from "./report-row";

/** `/kits/reports/[id]`: one kit's reports, and the decision on them (#1247). */
export function ReportScreen({ id }: { id: string }) {
	const { isAuthenticated } = useConvexAuth();
	// The raw URL segment: the query reads a mistyped one as not found.
	const open = useQuery(
		api.admin.kitReports.openCase,
		isAuthenticated ? { caseId: id } : "skip"
	);
	return (
		<>
			<KitHeader
				from={{ href: "/kits/reports", label: "Reports" }}
				title={open?.version.name ?? "A kit"}
			/>
			{open === undefined ? <Reading>Reading the reports…</Reading> : null}
			{open === null ? (
				<EmptyState
					description="There's no report with this id."
					pose="curious"
					title="Nothing here"
				/>
			) : null}
			{open ? <ReportBody open={open} /> : null}
		</>
	);
}

function ReportBody({ open }: { open: OpenCase }) {
	const { maker, state, version } = open;
	return (
		<div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_26rem]">
			<div className="flex flex-col gap-2">
				<p className="type-small text-ink-muted">
					The version last reported, which people had.
				</p>
				<KitVersion version={version} />
			</div>
			<div className="flex flex-col gap-6">
				<Card size="sm">
					<CardHeader>
						<CardTitle>{reportedBy(open.reports)}</CardTitle>
						<div className="flex flex-wrap items-center gap-2">
							<Badge variant={CASE_VARIANT[state]}>{CASE_LABEL[state]}</Badge>
							{open.serious ? <Badge variant="coral">Serious</Badge> : null}
						</div>
					</CardHeader>
					<CardContent>
						{open.own ? (
							<p className="text-ink-muted">
								You made or entered this kit, so what they said is for another
								admin to read.
							</p>
						) : (
							<ul className="flex flex-col gap-5">
								{open.list.map((report) => (
									<ReportRow key={report.id} report={report} />
								))}
							</ul>
						)}
					</CardContent>
				</Card>
				<MakerCard credit={open.credit} maker={maker} />
				{state === "open" ? (
					<>
						<TimeLeft dueAt={open.dueAt} />
						<ReportDecision open={open} />
					</>
				) : (
					<p className="text-ink-muted">
						{CASE_LABEL[state]}
						{open.decidedAt === undefined
							? null
							: ` ${formatDateTime(open.decidedAt)}`}{" "}
						by <code>{open.decidedBy}</code>
					</p>
				)}
				<Link
					className="underline underline-offset-4"
					href={`/kits/${open.kitId}` as Route}
				>
					This kit's versions and reviews
				</Link>
			</div>
		</div>
	);
}

function TimeLeft({ dueAt }: { dueAt: number }) {
	const { overdue, text } = timeLeft(dueAt, useHourNow());
	return <p className={overdue ? "text-coral-text" : undefined}>{text}</p>;
}
