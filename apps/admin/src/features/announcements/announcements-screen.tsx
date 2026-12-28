"use client";

import { api } from "@xolace/backend/api";
import { Button } from "@xolace/ui/components/button";
import { Spinner } from "@xolace/ui/components/spinner";
import { useConvexAuth, usePaginatedQuery } from "convex/react";
import { PlusIcon } from "lucide-react";
import Link from "next/link";

import { formatDateTime } from "@/features/credits/format";
import { ListTable } from "@/features/credits/list-table";
import { EmptyState } from "@/features/flux/empty-state";
import {
	PageHeader,
	PageHeaderActions,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";

import { LinkLines } from "./link-lines";
import { TopReactions } from "./reaction-counts";

const PAGE_SIZE = 25;

/** `/announcements`: what Xolace has told everyone, newest first (#1320). */
export function AnnouncementsScreen() {
	const { isAuthenticated } = useConvexAuth();
	const { loadMore, results, status } = usePaginatedQuery(
		api.admin.announcements.list,
		isAuthenticated ? {} : "skip",
		{ initialNumItems: PAGE_SIZE }
	);
	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>Announcements</PageHeaderTitle>
					<PageHeaderActions>
						<Button
							nativeButton={false}
							render={<Link href="/announcements/new" />}
						>
							<PlusIcon />
							New announcement
						</Button>
					</PageHeaderActions>
				</PageHeaderHeading>
				<PageHeaderDescription>
					What Xolace tells everyone, in the Xolace chat at the top of Connect.
					Newest first.
				</PageHeaderDescription>
			</PageHeader>

			{status === "LoadingFirstPage" ? (
				<div
					aria-live="polite"
					className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
				>
					<Spinner />
					Reading the announcements…
				</div>
			) : null}
			{status !== "LoadingFirstPage" && results.length === 0 ? (
				<EmptyState
					description="The first one you publish adds Xolace to everyone's Connect."
					pose="writer"
					title="No announcements yet"
				/>
			) : null}
			{results.length > 0 ? (
				<div className="flex flex-col items-start gap-4">
					<ListTable
						empty=""
						head={["Announcement", "By", "Published", "Reactions", "Edit"]}
						rows={results.map((row) => ({
							cells: [
								<div
									className="flex max-w-md flex-col gap-1 whitespace-normal"
									key="announcement"
								>
									{row.title ? (
										<strong className="wrap-anywhere text-ink">
											{row.title}
										</strong>
									) : null}
									<p className="wrap-anywhere line-clamp-4 whitespace-pre-wrap">
										{row.text}
									</p>
									<LinkLines links={row.links} text={row.text} />
								</div>,
								<code key="by">{row.by}</code>,
								<div
									className="flex max-w-32 flex-col gap-1 whitespace-normal"
									key="published"
								>
									<time dateTime={new Date(row.publishedAt).toISOString()}>
										{formatDateTime(row.publishedAt)}
									</time>
									{row.edited ? (
										<span className="type-small text-ink-muted">
											Edited {formatDateTime(row.edited.at)} by{" "}
											<code>{row.edited.by}</code>
										</span>
									) : null}
								</div>,
								<TopReactions key="reactions" reactions={row.reactions} />,
								<Button
									key="edit"
									nativeButton={false}
									render={<Link href={`/announcements/${row.itemId}`} />}
									size="sm"
									variant="outline"
								>
									Edit
								</Button>,
							],
							key: row.itemId,
						}))}
					/>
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
