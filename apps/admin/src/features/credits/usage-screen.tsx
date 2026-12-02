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
import { UsageTable } from "./usage-table";
import { useMinuteNow, utcMonthStart } from "./use-minute-now";

/** Months the page shows: a year, to compare the allotments against. */
const MONTHS = 12;

/** `/credits/usage`: talk minutes and estimated cost per month and tier. */
export function UsageScreen() {
	const { isAuthenticated } = useConvexAuth();
	// The query only needs the month: passing its start keeps the args the
	// same all month (no reload each minute), and a new UTC month still
	// shows within a minute without a reload.
	const now = utcMonthStart(useMinuteNow());
	const rows = useQuery(
		api.admin.credits.talkUsage,
		isAuthenticated ? { months: MONTHS, now } : "skip"
	);

	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>Talk usage</PageHeaderTitle>
				</PageHeaderHeading>
				<PageHeaderDescription>
					Talks settled each UTC month, by the user's tier when the talk ended,
					with the talk minutes charged and an estimated cost (about $0.10 a
					talk minute plus $0.05 a talk). For sizing the 5- and 30-minute
					allotments. Counted from when this view shipped; earlier months read
					as zero. Unreported talks connected but their end never reached
					Xolace: the voice provider billed them, and they are in none of the
					other columns, so the estimate runs low by about that many talks.
				</PageHeaderDescription>
			</PageHeader>

			{rows === undefined ? (
				<div
					aria-live="polite"
					className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
				>
					<Spinner />
					Reading usage…
				</div>
			) : (
				<UsageTable rows={rows} />
			)}
		</>
	);
}
