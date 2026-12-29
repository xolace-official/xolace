"use client";

import { api } from "@xolace/backend/api";
import { Button } from "@xolace/ui/components/button";
import { Spinner } from "@xolace/ui/components/spinner";
import { useConvexAuth, usePaginatedQuery } from "convex/react";
import Link from "next/link";
import { formatDateTime } from "@/features/credits/format";
import { ListTable } from "@/features/credits/list-table";
import { minuteOf } from "@/features/credits/use-minute-now";
import { timeLeft } from "@/features/kits/queue/review-model";
import { PersonName } from "./person-name";
import {
	OUTCOME_LABEL,
	type ReportRow,
	reasonLabel,
	SOURCE_LABEL,
} from "./report-model";

const PAGE_SIZE = 25;

/** One list of the queue, paged by itself, so that the next page never lands above another list. */
export function useQueue(show: "severe" | "xolacer" | "normal" | "closed") {
	const { isAuthenticated } = useConvexAuth();
	return usePaginatedQuery(
		api.admin.chatReports.listQueue,
		isAuthenticated ? { show } : "skip",
		{ initialNumItems: PAGE_SIZE }
	);
}
export type Queue = ReturnType<typeof useQueue>;

export function QueueList({
	now,
	queue: { loadMore, results, status },
}: {
	/** For how long is left. None on closed ones, which say how they ended. */
	now?: number;
	queue: Queue;
}) {
	return (
		<div className="flex flex-col items-start gap-4">
			<ListTable
				empty="None"
				head={[
					"Reason",
					"Who it's about",
					"Reported by",
					"Reported",
					now === undefined ? "Outcome" : "Time left",
				]}
				rows={results.map((row) => ({
					cells: [
						<div className="min-w-32 whitespace-normal" key="reason">
							<Link
								className="text-ink underline underline-offset-4"
								href={`/chat-reports/${row._id}`}
							>
								{reasonLabel(row)}
							</Link>
						</div>,
						<div className="min-w-32 max-w-56 whitespace-normal" key="about">
							<PersonName person={row.about} />
						</div>,
						SOURCE_LABEL[row.source],
						<time
							dateTime={new Date(row.createdAt).toISOString()}
							key="reported"
						>
							{formatDateTime(row.createdAt)}
						</time>,
						now === undefined ? (
							row.action && OUTCOME_LABEL[row.action]
						) : (
							<TimeLeft dueAt={row.dueAt} key="due" now={now} />
						),
					],
					key: row._id,
				}))}
			/>
			{status === "CanLoadMore" || status === "LoadingMore" ? (
				<Button
					disabled={status === "LoadingMore"}
					focusableWhenDisabled
					onClick={() => loadMore(PAGE_SIZE)}
					variant="outline"
				>
					{status === "LoadingMore" ? <Spinner /> : null}
					Load more
				</Button>
			) : null}
		</div>
	);
}

export function TimeLeft({
	dueAt,
	now,
}: Pick<ReportRow, "dueAt"> & { now: number }) {
	const { overdue, text } = timeLeft(dueAt, minuteOf(now));
	return (
		<span className={overdue ? "text-coral-text" : undefined}>{text}</span>
	);
}
