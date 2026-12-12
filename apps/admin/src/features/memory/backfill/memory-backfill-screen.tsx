"use client";

import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import { Spinner } from "@xolace/ui/components/spinner";
import { useConvexAuth, useQuery } from "convex/react";
import { useState } from "react";

import {
	PageHeader,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";

import { PlanForm } from "./plan-form";
import { RecentRuns } from "./recent-runs";
import { RunDetail } from "./run-detail";

/**
 * `/memory/backfill`: plan, start, pause and resume the memory backfill
 * (#1086). Everything here is live: a run's state and progress update as
 * the backend works. The run shown is the one staff picked or just planned,
 * else the newest.
 */
export function MemoryBackfillScreen() {
	const { isAuthenticated } = useConvexAuth();
	const runs = useQuery(
		api.admin.memoryBackfill.recentBackfills,
		isAuthenticated ? {} : "skip"
	);
	const [picked, setPicked] = useState<Id<"memory_backfills"> | null>(null);
	const selectedId = picked ?? runs?.[0]?.backfillId ?? null;
	const run = useQuery(
		api.admin.memoryBackfill.backfill,
		isAuthenticated && selectedId !== null ? { backfillId: selectedId } : "skip"
	);

	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>Memory backfill</PageHeaderTitle>
				</PageHeaderHeading>
				<PageHeaderDescription>
					Gives sessions from before memory items what new sessions get: an
					episode, memory items and a memory profile build. It runs at low
					priority, one user at a time. Planning is free; starting a run spends
					money, shown as Backfill on the memory cost screen. Every step is
					recorded with your name.
				</PageHeaderDescription>
			</PageHeader>

			<div className="flex flex-col gap-8">
				<Card>
					<CardHeader>
						<CardTitle>Plan a run</CardTitle>
					</CardHeader>
					<CardContent>
						<PlanForm onPlanned={setPicked} />
					</CardContent>
				</Card>

				{selectedId === null ? null : (
					<Card>
						<CardHeader>
							<CardTitle>This run</CardTitle>
							<CardDescription>
								Live: it updates as the backfill works.
							</CardDescription>
						</CardHeader>
						<CardContent>
							<SelectedRun run={run} />
						</CardContent>
					</Card>
				)}

				<section aria-label="Recent runs" className="flex flex-col gap-3">
					<h2 className="type-h text-ink">Recent runs</h2>
					{runs === undefined ? (
						<Loading />
					) : (
						<RecentRuns
							onSelect={setPicked}
							runs={runs}
							selectedId={selectedId}
						/>
					)}
				</section>
			</div>
		</>
	);
}

function SelectedRun({
	run,
}: {
	run: ReturnType<typeof useQuery<typeof api.admin.memoryBackfill.backfill>>;
}) {
	if (run === undefined) {
		return <Loading />;
	}
	if (run === null) {
		return (
			<p className="type-body text-ink-muted">
				That run doesn't exist on this deployment.
			</p>
		);
	}
	return <RunDetail key={run.backfillId} run={run} />;
}

function Loading() {
	return (
		<div
			aria-live="polite"
			className="flex min-h-32 items-center justify-center gap-3 text-muted-foreground"
		>
			<Spinner />
			Reading…
		</div>
	);
}
