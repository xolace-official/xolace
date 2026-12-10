"use client";

import { api } from "@xolace/backend/api";
import { Button } from "@xolace/ui/components/button";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@xolace/ui/components/select";
import { Spinner } from "@xolace/ui/components/spinner";
import { useConvexAuth, usePaginatedQuery } from "convex/react";
import { useState } from "react";

import { EmptyState } from "@/features/flux/empty-state";
import {
	PageHeader,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";

import { useFeedbackFilters } from "./feedback-filters";
import { FeedbackTable } from "./feedback-table";
import {
	FEEDBACK_KINDS,
	FEEDBACK_STATUSES,
	KIND_LABEL,
	STATUS_LABEL,
} from "./labels";

const PAGE_SIZE = 50;

const KIND_ITEMS = [
	{ label: "Every kind", value: null },
	...FEEDBACK_KINDS.map((kind) => ({ label: KIND_LABEL[kind], value: kind })),
];
const STATUS_ITEMS = [
	{ label: "Any status", value: null },
	...FEEDBACK_STATUSES.map((status) => ({
		label: STATUS_LABEL[status],
		value: status,
	})),
];

/** `/feedback`: every product feedback item, newest first (#1066). */
export function FeedbackScreen() {
	const { isAuthenticated } = useConvexAuth();
	const [filters, setFilters] = useFeedbackFilters();
	const [now] = useState(() => Date.now());
	const { results, status, loadMore } = usePaginatedQuery(
		api.admin.productFeedback.list,
		isAuthenticated
			? {
					...(filters.kind && { kind: filters.kind }),
					...(filters.status && { status: filters.status }),
				}
			: "skip",
		{ initialNumItems: PAGE_SIZE }
	);
	const filtered = filters.kind !== null || filters.status !== null;

	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>Feedback</PageHeaderTitle>
				</PageHeaderHeading>
				<PageHeaderDescription>
					What people tell us about the app: problems, ideas, concerns about
					another user, flagged chat messages, and older Settings feedback
					(Other). Newest first. The inbox gets an alert for each problem, idea
					and concern, never with their words.
				</PageHeaderDescription>
			</PageHeader>

			<div className="flex flex-col gap-3 md:flex-row">
				<Select
					items={KIND_ITEMS}
					onValueChange={(kind) =>
						setFilters({ kind: FEEDBACK_KINDS.find((k) => k === kind) ?? null })
					}
					value={filters.kind}
				>
					<SelectTrigger aria-label="Kind" className="md:w-48">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectGroup>
							{KIND_ITEMS.map((item) => (
								<SelectItem key={item.label} value={item.value}>
									{item.label}
								</SelectItem>
							))}
						</SelectGroup>
					</SelectContent>
				</Select>
				<Select
					items={STATUS_ITEMS}
					onValueChange={(next) =>
						setFilters({
							status: FEEDBACK_STATUSES.find((s) => s === next) ?? null,
						})
					}
					value={filters.status}
				>
					<SelectTrigger aria-label="Status" className="md:w-48">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectGroup>
							{STATUS_ITEMS.map((item) => (
								<SelectItem key={item.label} value={item.value}>
									{item.label}
								</SelectItem>
							))}
						</SelectGroup>
					</SelectContent>
				</Select>
			</div>

			{status === "LoadingFirstPage" ? (
				<div
					aria-live="polite"
					className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
				>
					<Spinner />
					Reading the feedback…
				</div>
			) : null}
			{status !== "LoadingFirstPage" && results.length === 0 ? (
				<EmptyState
					description={
						filtered
							? "Nothing matches these filters."
							: "No one has sent product feedback yet."
					}
					pose="celebrate"
					title={filtered ? "Nothing matches" : "No feedback yet"}
				/>
			) : null}
			{results.length > 0 ? (
				<div className="flex flex-col items-start gap-4">
					<FeedbackTable empty="" now={now} rows={results} />
					{status === "CanLoadMore" || status === "LoadingMore" ? (
						<Button
							disabled={status === "LoadingMore"}
							onClick={() => loadMore(PAGE_SIZE)}
							variant="outline"
						>
							{status === "LoadingMore" ? <Spinner /> : null}
							Load more
						</Button>
					) : null}
				</div>
			) : null}
		</>
	);
}
