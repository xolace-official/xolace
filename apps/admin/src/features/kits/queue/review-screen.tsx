"use client";

import { api } from "@xolace/backend/api";
import { KIT_REVIEW } from "@xolace/backend/shared";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import type { Route } from "next";
import Link from "next/link";
import { runAction } from "@/features/content/run-action";
import { EmptyState } from "@/features/flux/empty-state";
import { useHourNow } from "@/features/shell/use-hour-now";
import { isEntered } from "../all/kits-model";
import { KitHeader } from "../kit-header";
import { AppealCard } from "./appeal-card";
import { Decided } from "./decided";
import { Decision } from "./decision";
import { KitVersion } from "./kit-version";
import { MakerCard } from "./maker-card";
import { PartnerApproval } from "./partner-approval";
import { Reading } from "./reading";
import { type OpenReview, STATE_LABEL, timeLeft } from "./review-model";

/** `/kits/queue/[id]`: one kit to review, and the decision on it (#1244, #1245). */
export function ReviewScreen({ id }: { id: string }) {
	const { isAuthenticated } = useConvexAuth();
	// The raw URL segment: the query reads a mistyped one as not found.
	const open = useQuery(
		api.admin.kits.openReview,
		isAuthenticated ? { reviewId: id } : "skip"
	);
	return (
		<>
			<KitHeader
				from={{ href: "/kits/queue", label: "Queue" }}
				title={open?.version.name ?? "A kit"}
			/>
			{open === undefined ? <Reading>Reading the kit…</Reading> : null}
			{open === null ? (
				<EmptyState
					description="Its maker deleted it, or there's no review with this id."
					pose="curious"
					title="Nothing to review here"
				/>
			) : null}
			{open ? <ReviewBody open={open} /> : null}
		</>
	);
}

function ReviewBody({ open }: { open: OpenReview }) {
	const decide = useMutation(api.admin.kits.decide);
	const { diff, first, maker, own, rejectedIt, review, version } = open;
	return (
		<div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_26rem]">
			<KitVersion diff={diff} kind={review.kind} version={version} />
			<div className="flex flex-col gap-6">
				<MakerCard credit={review.credit} maker={maker} />
				{first ? (
					<AppealCard
						first={first}
						// Once decided, the decision below carries it.
						note={review.state === "waiting" ? review.appeal?.note : undefined}
					/>
				) : null}
				{review.state === "waiting" ? (
					<>
						<PartnerApproval review={review} />
						<TimeLeft dueAt={review.dueAt} />
						<Decision
							entered={isEntered({ maker })}
							kind={review.kind}
							onDecide={(decision) =>
								runAction(
									() =>
										decide({
											...decision,
											reviewId: review.id,
											rulesVersion: KIT_REVIEW.rulesVersion,
										}),
									`“${version.name}”: ${STATE_LABEL[decision.outcome].toLowerCase()}`
								)
							}
							own={own}
							rejectedIt={rejectedIt}
						/>
					</>
				) : (
					<Card size="sm">
						<CardHeader>
							<CardTitle>
								{review.state === "taken_back" ? "No decision" : "Decision"}
							</CardTitle>
						</CardHeader>
						<CardContent>
							<Decided review={review} />
						</CardContent>
					</Card>
				)}
				<Link
					className="underline underline-offset-4"
					href={`/kits/${open.kitId}` as Route}
				>
					This kit's versions and reviews
				</Link>
			</div>
		</div>
	);
}

function TimeLeft({ dueAt }: { dueAt: number }) {
	const { overdue, text } = timeLeft(dueAt, useHourNow());
	return <p className={overdue ? "text-coral-text" : undefined}>{text}</p>;
}
