import { formatDateTime } from "@/features/credits/format";
import { type Report, reasonLabel, SURFACE_LABEL } from "./report-model";

/** One report: what for, where from and what they wrote. Never who sent it. */
export function ReportRow({ report }: { report: Report }) {
	const { createdAt, email, note, surface, version } = report;
	return (
		<li className="flex flex-col gap-1">
			<p>{reasonLabel(report)}</p>
			{note ? <p className="whitespace-pre-wrap">“{note}”</p> : null}
			<p className="type-small text-ink-muted">
				{SURFACE_LABEL[surface]}, {formatDateTime(createdAt)}
				{version === undefined ? null : ` · version ${version}`}
			</p>
			{email ? (
				<p className="type-small">
					<a className="underline underline-offset-4" href={`mailto:${email}`}>
						{email}
					</a>{" "}
					<span className="text-ink-muted">
						Only to reply: it's deleted once this is decided.
					</span>
				</p>
			) : null}
		</li>
	);
}
