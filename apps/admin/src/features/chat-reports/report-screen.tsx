"use client";

import { api } from "@xolace/backend/api";
import { useConvexAuth, useQuery } from "convex/react";
import { useLastRead } from "@/features/announcements/use-last-read";
import { useMinuteNow } from "@/features/credits/use-minute-now";
import { EmptyState } from "@/features/flux/empty-state";
import { KitHeader } from "@/features/kits/kit-header";
import { Reading } from "@/features/kits/queue/reading";
import { DecideSection } from "./decide-section";
import { EvidenceSection } from "./evidence-section";
import { LockCard } from "./lock-card";
import { NotesSection } from "./notes-section";
import { OtherReports, Restrictions } from "./other-reports";
import { PauseCard } from "./pause-card";
import { ReportFacts } from "./report-facts";
import { reasonLabel } from "./report-model";
import { useEvidence } from "./use-evidence";

/** `/chat-reports/<id>`: a report, what was said, and what staff do about it (#1316). */
export function ReportScreen({ reportId }: { reportId: string }) {
	const { isAuthenticated } = useConvexAuth();
	const now = useMinuteNow();
	// The address as typed: a mistyped one is no report.
	const { current, last: report } = useLastRead(
		useQuery(
			api.admin.chatReports.get,
			isAuthenticated ? { now, reportId } : "skip"
		)
	);
	const { evidence, retry } = useEvidence(reportId, report !== null);
	return (
		<>
			<KitHeader
				from={{ href: "/chat-reports", label: "Chat reports" }}
				title={report ? reasonLabel(report) : "Chat report"}
			/>
			{current === undefined ? <Reading>Opening the report…</Reading> : null}
			{current === null && !report ? (
				<EmptyState
					description="The address is wrong."
					pose="curious"
					title="This report isn't here"
				/>
			) : null}
			{report ? (
				<div className="grid items-start gap-10 xl:grid-cols-[minmax(0,1fr)_24rem]">
					<EvidenceSection
						evidence={evidence}
						onRetry={retry}
						report={report}
					/>
					<div className="flex min-w-0 flex-col gap-8">
						<ReportFacts report={report} />
						<DecideSection report={report} />
						<LockCard report={report} />
						<PauseCard report={report} />
						<NotesSection report={report} />
						{report.sameMessage.length > 0 ? (
							<OtherReports
								reports={report.sameMessage}
								title="Also reported about this message"
							>
								Each one is decided on its own.
							</OtherReports>
						) : null}
						<OtherReports
							reports={report.history}
							title="Other reports about them"
						/>
						<Restrictions report={report} />
					</div>
				</div>
			) : null}
		</>
	);
}
