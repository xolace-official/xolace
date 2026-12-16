"use client";

import { api } from "@xolace/backend/api";
import {
	Breadcrumb,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbList,
	BreadcrumbPage,
	BreadcrumbSeparator,
} from "@xolace/ui/components/breadcrumb";
import { Spinner } from "@xolace/ui/components/spinner";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import Link from "next/link";

import { runAction } from "@/features/content/run-action";
import { EmptyState } from "@/features/flux/empty-state";
import {
	PageHeader,
	PageHeaderBreadcrumbs,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";

import { EscalationDetail } from "./escalation-detail";
import { TRIGGER_LABEL } from "./labels";

/** `/escalations/[id]`: one escalation event and its review (#992). */
export function EscalationDetailScreen({ id }: { id: string }) {
	const { isAuthenticated } = useConvexAuth();
	// The raw URL segment: the query reads a mistyped one as not found.
	const event = useQuery(
		api.admin.escalations.get,
		isAuthenticated ? { eventId: id } : "skip"
	);
	const markReviewed = useMutation(api.admin.escalations.markReviewed);
	const title = event ? TRIGGER_LABEL[event.triggerType] : "Escalation";

	return (
		<>
			<PageHeader>
				<PageHeaderBreadcrumbs>
					<Breadcrumb>
						<BreadcrumbList>
							<BreadcrumbItem>
								<BreadcrumbLink render={<Link href="/escalations" />}>
									Escalations
								</BreadcrumbLink>
							</BreadcrumbItem>
							<BreadcrumbSeparator />
							<BreadcrumbItem>
								<BreadcrumbPage>{title}</BreadcrumbPage>
							</BreadcrumbItem>
						</BreadcrumbList>
					</Breadcrumb>
				</PageHeaderBreadcrumbs>
				<PageHeaderHeading>
					<PageHeaderTitle>{title}</PageHeaderTitle>
				</PageHeaderHeading>
			</PageHeader>

			{event === undefined ? (
				<div
					aria-live="polite"
					className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
				>
					<Spinner />
					Reading the event…
				</div>
			) : null}
			{event === null ? (
				<EmptyState
					description="There's no escalation event with this id."
					pose="curious"
					title="Not found"
				/>
			) : null}
			{event ? (
				<EscalationDetail
					event={event}
					onMarkReviewed={(notes) =>
						runAction(async () => {
							const { changed } = await markReviewed({
								eventId: event._id,
								notes,
							});
							// Another admin reviewed it first: a review is final, so these
							// notes weren't saved. Say so instead of "Marked reviewed".
							if (!changed) {
								throw new Error(
									"Someone already reviewed this event. Your notes weren't saved."
								);
							}
						}, "Marked reviewed")
					}
				/>
			) : null}
		</>
	);
}
