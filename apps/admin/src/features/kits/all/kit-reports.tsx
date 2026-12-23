import { KIT_WHY_REASONS } from "@xolace/backend/shared";
import { Badge } from "@xolace/ui/components/badge";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import type { Route } from "next";
import Link from "next/link";
import { formatDateTime } from "@/features/credits/format";
import { CASE_LABEL, CASE_VARIANT, reportedBy } from "../reports/report-model";
import type { StaffKit } from "./kits-model";

/** Why a kit is off the shelf until it's fixed (#1247). */
export function Delisted({ kit: { delisting } }: { kit: StaffKit }) {
	if (!delisting) {
		return null;
	}
	const { admin, at, from, itemTakenDown, note, reason } = delisting;
	return (
		<div className="flex flex-col gap-1">
			<p>
				{from === "listed" ? "Off the shelf" : "Its link is closed"} since{" "}
				{formatDateTime(at)}{" "}
				{admin ? (
					<>
						by <code>{admin}</code>
					</>
				) : (
					"by a serious report"
				)}
			</p>
			{reason ? <p>{KIT_WHY_REASONS[reason]}</p> : null}
			{note ? <p className="whitespace-pre-wrap">“{note}”</p> : null}
			{itemTakenDown ? (
				<p>
					It goes back once a version without what was taken down is approved.
				</p>
			) : null}
		</div>
	);
}

/** What was taken down of it, by whom and why (#1248). */
export function TakenDown({ takedowns }: Pick<StaffKit, "takedowns">) {
	return takedowns.map(({ admin, at, item, note, reason, unfinished }) => (
		<div className="flex flex-col gap-1" key={at}>
			<p>
				{item ? `“${item}” taken down` : "Taken down"} {formatDateTime(at)} by{" "}
				<code>{admin}</code>
			</p>
			<p>{KIT_WHY_REASONS[reason]}</p>
			{note ? <p className="whitespace-pre-wrap">“{note}”</p> : null}
			{unfinished ? (
				<p className="text-ink-muted">
					Still clearing it from people's copies. Nobody can open it meanwhile,
					and if this stops it starts again within the hour.
				</p>
			) : null}
		</div>
	));
}

/** Every time a kit was reported, and what came of it. */
export function KitReports({ reports }: { reports: StaffKit["reports"] }) {
	if (reports.length === 0) {
		return null;
	}
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Reports</CardTitle>
			</CardHeader>
			<CardContent>
				<ul className="flex flex-col gap-5">
					{reports.map((report) => (
						<li className="flex flex-col gap-1.5" key={report.id}>
							<div className="flex flex-wrap items-center gap-2">
								<Badge variant={CASE_VARIANT[report.state]}>
									{CASE_LABEL[report.state]}
								</Badge>
								{report.serious ? <Badge variant="coral">Serious</Badge> : null}
							</div>
							<Link
								className="underline underline-offset-4"
								href={`/kits/reports/${report.id}` as Route}
							>
								{reportedBy(report.reports)}, {formatDateTime(report.openedAt)}
							</Link>
							{report.decidedAt === undefined ? null : (
								<p className="type-small text-ink-muted">
									Decided {formatDateTime(report.decidedAt)} by{" "}
									<code>{report.decidedBy}</code>
								</p>
							)}
						</li>
					))}
				</ul>
			</CardContent>
		</Card>
	);
}
