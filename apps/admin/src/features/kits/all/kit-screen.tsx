"use client";

import { api } from "@xolace/backend/api";
import { Badge } from "@xolace/ui/components/badge";
import { buttonVariants } from "@xolace/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import { useConvexAuth, useQuery } from "convex/react";
import type { Route } from "next";
import Link from "next/link";
import { formatDateTime } from "@/features/credits/format";
import { EmptyState } from "@/features/flux/empty-state";
import { KitHeader } from "../kit-header";
import { Decided } from "../queue/decided";
import { KitVersion } from "../queue/kit-version";
import { MakerCard } from "../queue/maker-card";
import { Reading } from "../queue/reading";
import { KitNumbers } from "./kit-numbers";
import { KitRemixes } from "./kit-remixes";
import { Delisted, KitReports, TakenDown } from "./kit-reports";
import {
	canChange,
	canWithdraw,
	isEntered,
	openReport,
	type StaffKit,
	stateLabel,
	takenBackLabel,
} from "./kits-model";
import { MakerPause } from "./maker-pause";
import { ShelfActions } from "./shelf-actions";
import { WithdrawDialog } from "./withdraw-dialog";

/** `/kits/[id]`: a kit's versions, reviews and reports (#1244, #1247). */
export function KitScreen({ id }: { id: string }) {
	const { isAuthenticated } = useConvexAuth();
	// The raw URL segment: the query reads a mistyped one as not found.
	const kit = useQuery(
		api.admin.kits.get,
		isAuthenticated ? { kitId: id } : "skip"
	);
	const name = kit?.versions[0]?.name ?? "A kit";
	return (
		<>
			<KitHeader from={{ href: "/kits", label: "Kits" }} title={name}>
				{kit && canChange(kit) ? (
					<Link
						className={buttonVariants({ variant: "outline" })}
						href={`/kits/${kit.id}/new-version` as Route}
					>
						New version
					</Link>
				) : null}
				{kit && canWithdraw(kit) ? (
					<WithdrawDialog kit={kit} name={name} />
				) : null}
				{kit && !openReport(kit) ? (
					<ShelfActions kit={kit} name={name} />
				) : null}
			</KitHeader>
			{kit === undefined ? <Reading>Reading the kit…</Reading> : null}
			{kit === null ? (
				<EmptyState
					description="It was deleted, its maker never shared it, or there's no kit with this id."
					pose="curious"
					title="Not found"
				/>
			) : null}
			{kit ? <KitBody kit={kit} /> : null}
		</>
	);
}

function KitBody({ kit }: { kit: StaffKit }) {
	const waiting = kit.reviews.filter(({ state }) => state === "waiting");
	return (
		<div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_26rem]">
			<section aria-label="Versions" className="flex flex-col gap-6">
				{kit.versions.map((version) => (
					<div className="flex flex-col gap-2" key={version.id}>
						<div className="flex flex-wrap items-center gap-2">
							<span className="type-small text-ink-muted">
								Saved {formatDateTime(version.createdAt)}
							</span>
							{version.live ? <Badge variant="mint">On the shelf</Badge> : null}
						</div>
						<KitVersion version={version} />
					</div>
				))}
			</section>
			<div className="flex flex-col gap-6">
				<Card size="sm">
					<CardHeader>
						<CardTitle>{stateLabel(kit.state)}</CardTitle>
					</CardHeader>
					<CardContent className="flex flex-col gap-2">
						<p className="text-ink-muted">
							Made {formatDateTime(kit.createdAt)}
							{kit.listedAt === undefined
								? null
								: ` · listed ${formatDateTime(kit.listedAt)}`}
						</p>
						<Delisted kit={kit} />
						<TakenDown takedowns={kit.takedowns} />
						{waiting.map(({ id, kind }) => (
							<Link
								className="underline underline-offset-4"
								href={`/kits/queue/${id}` as Route}
								key={id}
							>
								{kind === "content_gone"
									? "Review what's gone from it"
									: "Review it"}
							</Link>
						))}
					</CardContent>
				</Card>
				<MakerCard credit={kit.credit} maker={kit.maker}>
					<MakerPause kit={kit} />
				</MakerCard>
				<KitNumbers stats={kit.stats} />
				<KitReports reports={kit.reports} />
				<KitRemixes kitId={kit.id} />
				<Card size="sm">
					<CardHeader>
						<CardTitle>Reviews</CardTitle>
					</CardHeader>
					<CardContent>
						{kit.reviews.length + kit.takenBack.length === 0 ? (
							<p className="text-ink-muted">
								Never sent for review: it's shared by link only.
							</p>
						) : (
							<ul className="flex flex-col gap-5">
								{kit.reviews.map((review) => (
									<li key={review.id}>
										<Decided review={review} />
									</li>
								))}
							</ul>
						)}
						<TakenBack entered={isEntered(kit)} reviews={kit.takenBack} />
					</CardContent>
				</Card>
			</div>
		</div>
	);
}

/** Folded away, so the decisions stand out: nobody decided on these. */
function TakenBack({
	entered,
	reviews,
}: {
	entered: boolean;
	reviews: StaffKit["takenBack"];
}) {
	if (reviews.length === 0) {
		return null;
	}
	return (
		<details className="mt-5">
			<summary className="cursor-pointer">
				{takenBackLabel(reviews.length, entered)}
			</summary>
			<ul className="type-small mt-2 flex flex-col gap-1 text-ink-muted">
				{reviews.map((review) => (
					<li key={review.id}>Sent {formatDateTime(review.submittedAt)}</li>
				))}
			</ul>
		</details>
	);
}
