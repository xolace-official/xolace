import type { ReactNode } from "react";

import { formatDateTime } from "@/features/credits/format";

import {
	type BackfillRun,
	countOf,
	formatCount,
	formatEstimate,
} from "./backfill-model";

/** "150 of 310 users". */
const progress = (done: number, of: number, noun: string) =>
	`${formatCount(done)} of ${countOf(of, noun)}`;

/** A counted run's size, progress, estimate and who asked for it. */
export function RunFacts({ run }: { run: BackfillRun }) {
	const { estimate } = run;
	return (
		<dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
			<Fact label="Users">
				{progress(run.usersDone, run.users, "user")}
				{run.usersSkipped > 0 ? (
					<span className="block text-coral-text text-sm">
						{countOf(run.usersSkipped, "user")} skipped
					</span>
				) : null}
			</Fact>
			<Fact label="Sessions">
				{progress(run.sessionsDone, run.sessions, "session")}
			</Fact>
			<Fact label="Estimate">
				{formatEstimate(estimate.dollars)} · {countOf(run.calls, "call")}
				<span className="block text-ink-muted text-sm">
					{formatCount(estimate.inputTokens)} in ·{" "}
					{formatCount(estimate.outputTokens)} out ·{" "}
					{formatCount(estimate.embeddingTokens)} embedding tokens
				</span>
			</Fact>
			<Fact label="Requested by">
				<span className="font-mono text-sm">{run.requestedBy ?? "—"}</span>
			</Fact>
			<Fact label="Started">
				{run.startedAt === undefined
					? "Not yet"
					: formatDateTime(run.startedAt)}
			</Fact>
			<Fact label="Finished">
				{run.finishedAt === undefined
					? "Not yet"
					: formatDateTime(run.finishedAt)}
			</Fact>
		</dl>
	);
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div>
			<dt className="type-small text-ink-muted">{label}</dt>
			<dd className="type-body text-ink">{children}</dd>
		</div>
	);
}
