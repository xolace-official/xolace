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
import { useAction, useConvexAuth, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { runAction } from "@/features/content/run-action";
import { EmptyState } from "@/features/flux/empty-state";
import {
	PageHeader,
	PageHeaderBreadcrumbs,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";

import { FeedbackDetail } from "./feedback-detail";
import { type ContactEmail, KIND_LABEL, STATUS_LABEL } from "./labels";

/** `/feedback/[id]`: one product feedback item (#1066). */
export function FeedbackDetailScreen({ id }: { id: string }) {
	const { isAuthenticated } = useConvexAuth();
	// The raw URL segment: the query reads a mistyped one as not found.
	const item = useQuery(
		api.admin.productFeedback.get,
		isAuthenticated ? { feedbackId: id } : "skip"
	);
	const setStatus = useMutation(api.admin.productFeedback.setStatus);
	const readEmail = useAction(api.admin.productFeedback.contactEmail);
	const [email, setEmail] = useState<ContactEmail>();
	const feedbackId = item?._id;
	const mayContact = item?.mayContact === true;
	// Account deletion clears the sender but keeps `mayContact`: the lookup
	// stops, and an address already read is dropped.
	const hasSender = item?.profileId !== undefined;

	// Asked of Clerk each time the item is opened, never stored, and only
	// when the sender said yes.
	// biome-ignore lint/plugin/no-unreasoned-effect: asks Clerk for the sender's address through an action each time the item is opened, and drops a late answer
	useEffect(() => {
		if (!(feedbackId && mayContact && hasSender)) {
			setEmail(undefined);
			return;
		}
		let live = true;
		const ask = async () => {
			let result: ContactEmail;
			try {
				result = await readEmail({ feedbackId });
			} catch {
				result = { status: "failed" };
			}
			if (live) {
				setEmail(result);
			}
		};
		ask();
		return () => {
			live = false;
		};
	}, [feedbackId, mayContact, hasSender, readEmail]);

	return (
		<>
			<PageHeader>
				<PageHeaderBreadcrumbs>
					<Breadcrumb>
						<BreadcrumbList>
							<BreadcrumbItem>
								<BreadcrumbLink render={<Link href="/feedback" />}>
									Feedback
								</BreadcrumbLink>
							</BreadcrumbItem>
							<BreadcrumbSeparator />
							<BreadcrumbItem>
								<BreadcrumbPage>
									{item ? KIND_LABEL[item.kind] : "Item"}
								</BreadcrumbPage>
							</BreadcrumbItem>
						</BreadcrumbList>
					</Breadcrumb>
				</PageHeaderBreadcrumbs>
				<PageHeaderHeading>
					<PageHeaderTitle>
						{item ? `${KIND_LABEL[item.kind]} feedback` : "Feedback"}
					</PageHeaderTitle>
				</PageHeaderHeading>
			</PageHeader>

			{item === undefined ? (
				<div
					aria-live="polite"
					className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
				>
					<Spinner />
					Reading the feedback…
				</div>
			) : null}
			{item === null ? (
				<EmptyState
					description="There's no feedback with this id."
					pose="curious"
					title="Not found"
				/>
			) : null}
			{item ? (
				<FeedbackDetail
					email={hasSender ? email : { status: "no_sender" }}
					item={item}
					onSetStatus={(status) =>
						runAction(
							() => setStatus({ feedbackId: item._id, status }),
							`Marked ${STATUS_LABEL[status].toLowerCase()}`
						)
					}
				/>
			) : null}
		</>
	);
}
