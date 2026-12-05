"use client";

import { api } from "@xolace/backend/api";
import { Spinner } from "@xolace/ui/components/spinner";
import { useConvexAuth, useQuery } from "convex/react";

import {
	PageHeader,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";
import { PieceUsageView } from "./piece-usage-view";
import { useMinuteNow, utcDayStart } from "./use-minute-now";

/**
 * `/credits/pieces`: pieces made per UTC day and tier with their estimated
 * cost, failures and refusals by kind, and the month against the ceiling
 * (#1004).
 */
export function PieceUsageScreen() {
	const { isAuthenticated } = useConvexAuth();
	// The query only needs the day: passing its start keeps the args the
	// same all day, and a new UTC day still shows within a minute.
	const now = utcDayStart(useMinuteNow());
	const usage = useQuery(
		api.admin.pieces.usage,
		isAuthenticated ? { now } : "skip"
	);

	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>Piece usage</PageHeaderTitle>
				</PageHeaderHeading>
				<PageHeaderDescription>
					Pieces made each UTC day over the last 30 days, by the maker's tier,
					with the credits charged and an estimated ElevenLabs cost; then the
					pieces that failed and the words turned away, by kind. Facts only:
					staff never hear a piece or read its words.
				</PageHeaderDescription>
			</PageHeader>

			{usage === undefined ? (
				<div
					aria-live="polite"
					className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
				>
					<Spinner />
					Reading usage…
				</div>
			) : (
				<PieceUsageView usage={usage} />
			)}
		</>
	);
}
