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

import { useEscalationFilters } from "./escalation-filters";
import { EscalationTable } from "./escalation-table";
import { ESCALATION_REVIEWS, REVIEW_LABEL } from "./labels";

const PAGE_SIZE = 50;

const REVIEW_ITEMS = [
	{ label: "Any review state", value: null },
	...ESCALATION_REVIEWS.map((review) => ({
		label: REVIEW_LABEL[review],
		value: review,
	})),
];

/** `/escalations`: every escalation event, newest first (#992). */
export function EscalationsScreen() {
	const { isAuthenticated } = useConvexAuth();
	const [filters, setFilters] = useEscalationFilters();
	const [now] = useState(() => Date.now());
	const { results, status, loadMore } = usePaginatedQuery(
		api.admin.escalations.list,
		isAuthenticated
			? { ...(filters.review && { review: filters.review }) }
			: "skip",
		{ initialNumItems: PAGE_SIZE }
	);
	const filtered = filters.review !== null;

	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>Escalations</PageHeaderTitle>
				</PageHeaderHeading>
				<PageHeaderDescription>
					Each time the safeguard raised a crisis, from a session, Telegram, a
					letter, a piece or a gift. Newest first. It shows what the safeguard
					recorded and what the app did, never the person's words. Open one to
					see who it was. The staff inbox gets an alert for each new one.
				</PageHeaderDescription>
			</PageHeader>

			<Select
				items={REVIEW_ITEMS}
				onValueChange={(next) =>
					setFilters({
						review: ESCALATION_REVIEWS.find((r) => r === next) ?? null,
					})
				}
				value={filters.review}
			>
				<SelectTrigger aria-label="Review" className="md:w-56">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					<SelectGroup>
						{REVIEW_ITEMS.map((item) => (
							<SelectItem key={item.label} value={item.value}>
								{item.label}
							</SelectItem>
						))}
					</SelectGroup>
				</SelectContent>
			</Select>

			{status === "LoadingFirstPage" ? (
				<div
					aria-live="polite"
					className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
				>
					<Spinner />
					Reading the escalations…
				</div>
			) : null}
			{status !== "LoadingFirstPage" && results.length === 0 ? (
				<EmptyState
					description={
						filtered
							? "Nothing matches this filter."
							: "The safeguard hasn't raised a crisis yet."
					}
					pose="celebrate"
					title={filtered ? "Nothing matches" : "No escalations"}
				/>
			) : null}
			{results.length > 0 ? (
				<div className="flex flex-col items-start gap-4">
					<EscalationTable now={now} rows={results} />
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
