"use client";

import { api } from "@xolace/backend/api";
import { Spinner } from "@xolace/ui/components/spinner";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@xolace/ui/components/table";
import { useConvexAuth, useQuery } from "convex/react";
import type { Route } from "next";
import Link from "next/link";

import { EmptyState } from "@/features/flux/empty-state";
import {
	PageHeader,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";

import { formatDateTime } from "./format";

/** `/credits/flagged`: users a second refunded credit pack flagged (#969). */
export function FlaggedScreen() {
	const { isAuthenticated } = useConvexAuth();
	const flagged = useQuery(
		api.admin.credits.flaggedUsers,
		isAuthenticated ? {} : "skip"
	);

	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>Flagged for refunds</PageHeaderTitle>
				</PageHeaderHeading>
				<PageHeaderDescription>
					Users whose second credit pack was refunded, newest first. The flag
					blocks nothing: each refund already took its credits back. Open a user
					to see their packs and refunds.
				</PageHeaderDescription>
			</PageHeader>

			{flagged === undefined ? (
				<div
					aria-live="polite"
					className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
				>
					<Spinner />
					Reading the flags…
				</div>
			) : null}
			{flagged?.length === 0 ? (
				<EmptyState
					description="No one has had two credit packs refunded."
					pose="celebrate"
					title="No one flagged"
				/>
			) : null}
			{flagged && flagged.length > 0 ? (
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Profile</TableHead>
							<TableHead>Flagged</TableHead>
							<TableHead className="text-right">Refunded packs</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{flagged.map((user) => (
							<TableRow key={user.profileId}>
								<TableCell>
									<Link
										className="font-mono text-ink underline-offset-4 hover:underline"
										href={
											`/credits?user=${encodeURIComponent(user.profileId)}` as Route
										}
									>
										{user.profileId}
									</Link>
								</TableCell>
								<TableCell>{formatDateTime(user.flaggedAt)}</TableCell>
								<TableCell className="text-right">{user.refunds}</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			) : null}
		</>
	);
}
