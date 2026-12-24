"use client";

import { api } from "@xolace/backend/api";
import { Button } from "@xolace/ui/components/button";
import { Spinner } from "@xolace/ui/components/spinner";
import { useConvexAuth, usePaginatedQuery } from "convex/react";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useId } from "react";
import { ListTable } from "@/features/credits/list-table";
import { useHourNow } from "@/features/shell/use-hour-now";
import { Reading } from "../queue/reading";
import type { RowOf, WatchKind } from "./watch-model";

const PAGE_SIZE = 20;
const DAY_MS = 86_400_000;

/** One kind of flag, newest first: what it means, then its rows a page at a time. */
export function WatchSection<K extends WatchKind>({
	about,
	cellsOf,
	head,
	hrefOf,
	kind,
	title,
}: {
	about: string;
	/** What follows the kit's name in a row. */
	cellsOf: (row: RowOf<K>) => ReactNode[];
	head: readonly string[];
	/** Where the kit's name leads: the kit's own page unless said otherwise. */
	hrefOf?: (row: RowOf<K>) => string;
	kind: K;
	title: string;
}) {
	const id = useId();
	const { isAuthenticated } = useConvexAuth();
	const hour = useHourNow();
	// The UTC day is enough to tell a week has ended, and keeps the loaded pages.
	const now = hour - (hour % DAY_MS);
	const { loadMore, results, status } = usePaginatedQuery(
		api.admin.kitWatch.list,
		isAuthenticated ? { kind, now } : "skip",
		{ initialNumItems: PAGE_SIZE }
	);
	// The query answers with the kind it was asked for.
	const rows = results as RowOf<K>[];
	return (
		<section aria-labelledby={id} className="flex flex-col items-start gap-3">
			<div className="flex flex-col gap-1">
				<h2 className="type-h3 text-ink" id={id}>
					{title}
				</h2>
				<p className="type-small max-w-prose text-ink-muted">{about}</p>
			</div>
			{status === "LoadingFirstPage" ? (
				<Reading>Reading the flags…</Reading>
			) : (
				<ListTable
					// A page can come back empty with more behind it: some rows aren't
					// this admin's to see (`admin/kitWatch.ts`).
					empty={
						status === "Exhausted"
							? "Nothing flagged."
							: "Nothing you can see here yet: load more."
					}
					head={["Kit", ...head]}
					rows={rows.map((row, i) => ({
						cells: [
							<Link
								className="text-ink underline-offset-4 hover:underline"
								href={(hrefOf?.(row) ?? `/kits/${row.kitId}`) as Route}
								key="kit"
							>
								{row.name}
							</Link>,
							...cellsOf(row),
						],
						// A flag has no id to send (`admin/kitWatch.ts`).
						key: `${row.kitId}-${i}`,
					}))}
				/>
			)}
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
		</section>
	);
}
