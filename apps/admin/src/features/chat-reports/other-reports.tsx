import Link from "next/link";
import type { ReactNode } from "react";
import { formatDateTime } from "@/features/credits/format";
import { Section } from "@/features/credits/section";
import { OUTCOME_LABEL, type Report, reasonLabel } from "./report-model";

const None = () => <p className="text-ink-muted">None</p>;

export function OtherReports({
	children,
	reports,
	title,
}: {
	children?: ReactNode;
	reports: Report["history"];
	title: string;
}) {
	return (
		<Section title={title}>
			{children ? <p className="text-ink-muted">{children}</p> : null}
			{reports.length === 0 ? <None /> : null}
			<ul className="flex flex-col gap-3 empty:hidden">
				{reports.map((report) => (
					<li className="flex flex-col items-start" key={report._id}>
						<Link
							className="text-ink underline underline-offset-4"
							href={`/chat-reports/${report._id}`}
						>
							{reasonLabel(report)}
						</Link>
						<span className="type-small text-ink-muted">
							{formatDateTime(report.createdAt)} ·{" "}
							{report.action ? OUTCOME_LABEL[report.action] : "Open"}
						</span>
					</li>
				))}
			</ul>
		</Section>
	);
}

export function Restrictions({
	report: { restrictions },
}: {
	report: Pick<Report, "restrictions">;
}) {
	return (
		<Section title="Restrictions">
			{restrictions.length === 0 ? <None /> : null}
			<ul className="flex flex-col gap-1 empty:hidden">
				{restrictions.map(({ createdAt, kind, liftedAt, until }) => (
					<li key={createdAt}>
						{kind === "ban" || until === undefined
							? "Banned"
							: `Restricted until ${formatDateTime(until)}`}
						{liftedAt === undefined
							? null
							: ` · Lifted ${formatDateTime(liftedAt)}`}
					</li>
				))}
			</ul>
		</Section>
	);
}
