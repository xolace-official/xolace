import type { Id } from "@xolace/backend/dataModel";
import { Badge } from "@xolace/ui/components/badge";
import { Button } from "@xolace/ui/components/button";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@xolace/ui/components/table";

import { formatDateTime } from "@/features/credits/format";

import {
	type BackfillRun,
	countOf,
	formatCount,
	formatEstimate,
	isCounting,
	periodLabel,
	STATE_LABEL,
	STATE_TONE,
	scopeLabel,
} from "./backfill-model";

/** The latest runs, newest first; View opens one above. */
export function RecentRuns({
	runs,
	selectedId,
	onSelect,
}: {
	runs: BackfillRun[];
	selectedId: Id<"memory_backfills"> | null;
	onSelect: (backfillId: Id<"memory_backfills">) => void;
}) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Planned</TableHead>
					<TableHead>State</TableHead>
					<TableHead>Scope</TableHead>
					<TableHead>Started</TableHead>
					<TableHead>Users</TableHead>
					<TableHead>Sessions</TableHead>
					<TableHead className="text-right">Estimate</TableHead>
					<TableHead>Requested by</TableHead>
					<TableHead />
				</TableRow>
			</TableHeader>
			<TableBody>
				{runs.map((run) => (
					<TableRow
						data-state={run.backfillId === selectedId ? "selected" : undefined}
						key={run.backfillId}
					>
						<TableCell>{formatDateTime(run.createdAt)}</TableCell>
						<TableCell>
							<Badge variant={STATE_TONE[run.state]}>
								{STATE_LABEL[run.state]}
							</Badge>
						</TableCell>
						<TableCell>
							{scopeLabel(run)}
							<span className="block text-ink-muted text-sm">
								{periodLabel(run)}
							</span>
						</TableCell>
						<TableCell>
							{run.startedAt === undefined
								? "—"
								: formatDateTime(run.startedAt)}
						</TableCell>
						{run.state === "finding" ? (
							// Nothing is counted until finding ends: 0 of 0 would mislead.
							<>
								<TableCell className="text-ink-muted">Finding…</TableCell>
								<TableCell className="text-ink-muted">Finding…</TableCell>
							</>
						) : (
							<>
								<TableCell>
									{formatCount(run.usersDone)} of {formatCount(run.users)}
									{run.usersSkipped > 0 ? (
										<span className="block text-coral-text text-sm">
											{formatCount(run.usersSkipped)} skipped
										</span>
									) : null}
								</TableCell>
								<TableCell>
									{formatCount(run.sessionsDone)} of {formatCount(run.sessions)}
								</TableCell>
							</>
						)}
						<TableCell className="text-right">
							{isCounting(run.state) ? (
								"Counting…"
							) : (
								<>
									{formatEstimate(run.estimate.dollars)}
									<span className="block text-ink-muted text-sm">
										{countOf(run.calls, "call")}
									</span>
								</>
							)}
						</TableCell>
						<TableCell className="font-mono text-sm">
							{run.requestedBy ?? "—"}
						</TableCell>
						<TableCell>
							<Button
								aria-label={`View the run planned ${formatDateTime(run.createdAt)}`}
								onClick={() => onSelect(run.backfillId)}
								size="sm"
								variant="outline"
							>
								View
							</Button>
						</TableCell>
					</TableRow>
				))}
				{runs.length === 0 ? (
					<TableRow>
						<TableCell className="text-muted-foreground" colSpan={9}>
							No backfill has been planned yet.
						</TableCell>
					</TableRow>
				) : null}
			</TableBody>
		</Table>
	);
}
