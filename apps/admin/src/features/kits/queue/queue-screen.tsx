"use client";

import { api } from "@xolace/backend/api";
import { useConvexAuth, useQuery } from "convex/react";
import { EmptyState } from "@/features/flux/empty-state";
import {
	PageHeader,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";
import { QueueTable } from "./queue-table";
import { Reading } from "./reading";
import { RULES_URL } from "./review-model";
import { useKitWorkload } from "./use-kit-workload";
import { WorkloadStrip } from "./workload-strip";

/** `/kits/queue`: kits people sent for the shelf (#1244). */
export function QueueScreen() {
	const { isAuthenticated } = useConvexAuth();
	const rows = useQuery(
		api.admin.kits.listQueue,
		isAuthenticated ? {} : "skip"
	);
	const { now, workload } = useKitWorkload();

	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>Queue</PageHeaderTitle>
				</PageHeaderHeading>
				<PageHeaderDescription>
					Kits people sent for the shelf, the least time left first. Each is
					decided within 72 hours, against the{" "}
					<a
						className="underline underline-offset-4"
						href={RULES_URL}
						rel="noreferrer"
						target="_blank"
					>
						review rules
					</a>
					. Nothing goes on the shelf without an approval here.
				</PageHeaderDescription>
			</PageHeader>

			{rows === undefined || workload === undefined ? (
				<Reading>Reading the queue…</Reading>
			) : (
				<div className="flex flex-col gap-8">
					<WorkloadStrip now={now} workload={workload} />
					{rows.length === 0 ? (
						<EmptyState
							description="Nobody is waiting on a review."
							pose="celebrate"
							title="All caught up"
						/>
					) : (
						<QueueTable now={now} rows={rows} />
					)}
				</div>
			)}
		</>
	);
}
