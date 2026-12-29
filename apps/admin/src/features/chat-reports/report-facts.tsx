import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { formatDateTime } from "@/features/credits/format";
import { useMinuteNow } from "@/features/credits/use-minute-now";
import { outcomeOf } from "./outcomes";
import { PersonName } from "./person-name";
import { TimeLeft } from "./queue-list";
import { type Report, SOURCE_LABEL } from "./report-model";
import { FOCUS_ID } from "./use-focus-next";

/** Who and when, and where a worry about someone's safety is followed up. */
export function ReportFacts({ report }: { report: Report }) {
	const now = useMinuteNow();
	const { about, action, escalationId, profileId, reporter, resolvedAt } =
		report;
	return (
		<div className="flex flex-col gap-6">
			<dl className="flex flex-col gap-4">
				<Fact id={FOCUS_ID.about} label="Who it's about">
					<PersonName person={about} />
					{about.isDeleted ? (
						about.name && <Gone />
					) : (
						<Link
							className="type-small break-all font-mono text-ink underline underline-offset-4"
							href={`/credits?user=${encodeURIComponent(profileId)}` as Route}
						>
							{profileId}
						</Link>
					)}
				</Fact>
				{reporter ? (
					<Fact label="Who reported it">
						<PersonName person={reporter} />
						{reporter.isDeleted ? <Gone /> : null}
						<span className="type-small text-ink-muted">
							Never tell the person reported who this was.
						</span>
					</Fact>
				) : (
					<Fact label="Reported by">{SOURCE_LABEL[report.source]}</Fact>
				)}
				<Fact label="Reported">{formatDateTime(report.createdAt)}</Fact>
				<div aria-live="polite">
					{action && resolvedAt !== undefined ? (
						<Fact id={FOCUS_ID.outcome} label="Outcome">
							<span>
								{outcomeOf(report)} by <code>{report.resolvedBy}</code>,{" "}
								{formatDateTime(resolvedAt)}
							</span>
							{report.alsoHid ? <span>The message was hidden too</span> : null}
						</Fact>
					) : (
						<Fact label="Time left">
							<TimeLeft dueAt={report.dueAt} now={now} />
						</Fact>
					)}
				</div>
			</dl>
			{escalationId ? (
				<div className="flex flex-col items-start gap-1 rounded-lg border-2 border-line p-4">
					<p>
						This is also an escalation. Closing this report doesn't close it.
					</p>
					<Link
						className="text-ink underline underline-offset-4"
						href={`/escalations/${escalationId}`}
					>
						Open the escalation
					</Link>
				</div>
			) : null}
		</div>
	);
}

const Gone = () => (
	<span className="type-small text-ink-muted">They deleted their account.</span>
);

const Fact = ({
	children,
	id,
	label,
}: {
	children: ReactNode;
	/** On one that takes the keyboard's place (`use-focus-next.ts`). */
	id?: string;
	label: string;
}) => (
	<div
		className="flex flex-col items-start gap-1"
		id={id}
		tabIndex={id ? -1 : undefined}
	>
		<dt className="type-small text-ink-muted">{label}</dt>
		<dd className="flex min-w-0 max-w-full flex-col items-start gap-1">
			{children}
		</dd>
	</div>
);
