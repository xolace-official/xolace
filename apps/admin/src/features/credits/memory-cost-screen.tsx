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
import type { FunctionReturnType } from "convex/server";
import { Fragment } from "react";

import {
	PageHeader,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";
import { formatMonth } from "./format";
import { TIER_LABEL } from "./types";
import { useMinuteNow, utcMonthStart } from "./use-minute-now";

type MemoryCostRow = FunctionReturnType<
	typeof api.admin.memoryCost.memoryCostByTierAndFeature
>[number];

/** Months the page shows. */
const MONTHS = 6;
const NANOS_PER_DOLLAR = 1_000_000_000;
const COUNT = new Intl.NumberFormat("en-US");
// Memory calls cost fractions of a cent: four decimals.
const USD = new Intl.NumberFormat("en-US", {
	currency: "USD",
	maximumFractionDigits: 4,
	minimumFractionDigits: 2,
	style: "currency",
});
const usd = (nanos: number) => USD.format(nanos / NANOS_PER_DOLLAR);

const FEATURE_LABEL: Record<MemoryCostRow["feature"], string> = {
	backfill: "Backfill",
	episode: "Episodes",
	follow_up_anchor: "Follow-up anchors",
	follow_up_fit: "Follow-up tool fit",
	kit_draft: "Kit drafts",
	kit_tools: "Kit tools",
	kit_wording: "Kit wording checks",
	memory_corrections: "Corrections",
	memory_items: "Memory items",
	memory_profile: "Memory profile",
	memory_profile_lines: "Memory profile lines",
	recall: "Recall",
};

function byMonth(rows: readonly MemoryCostRow[]) {
	const months = new Map<string, MemoryCostRow[]>();
	for (const row of rows) {
		months.set(row.month, [...(months.get(row.month) ?? []), row]);
	}
	return [...months];
}

/**
 * `/credits/memory`: what memory model and embedding calls cost (#1076),
 * per UTC month, tier, feature and model. One user's: `userMemoryCost`.
 */
export function MemoryCostScreen() {
	const { isAuthenticated } = useConvexAuth();
	// The month's start keeps the args the same all month (see UsageScreen).
	const now = utcMonthStart(useMinuteNow());
	const rows = useQuery(
		api.admin.memoryCost.memoryCostByTierAndFeature,
		isAuthenticated ? { months: MONTHS, now } : "skip"
	);

	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>Memory cost</PageHeaderTitle>
				</PageHeaderHeading>
				<PageHeaderDescription>
					What personal memory's model and embedding calls cost each UTC month,
					by the user's tier at the call, what the call was for and the model,
					at list prices. For the free-tier cost review. Counted from when the
					ledger shipped; wiped and deleted users stay in these totals.
				</PageHeaderDescription>
			</PageHeader>

			{rows === undefined ? (
				<div
					aria-live="polite"
					className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
				>
					<Spinner />
					Reading memory cost…
				</div>
			) : (
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Month (UTC)</TableHead>
							<TableHead>Tier</TableHead>
							<TableHead>For</TableHead>
							<TableHead>Model</TableHead>
							<TableHead className="text-right">Calls</TableHead>
							<TableHead className="text-right">Input tokens</TableHead>
							<TableHead className="text-right">Output tokens</TableHead>
							<TableHead className="text-right">Cost</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{byMonth(rows).map(([month, monthRows]) => (
							<Fragment key={month}>
								{monthRows.map((row, i) => (
									<TableRow key={`${row.tier}|${row.feature}|${row.model}`}>
										<TableCell className="font-semibold text-ink">
											{i === 0 ? formatMonth(month) : ""}
										</TableCell>
										<TableCell>{TIER_LABEL[row.tier]}</TableCell>
										<TableCell>{FEATURE_LABEL[row.feature]}</TableCell>
										<TableCell>{row.model}</TableCell>
										<TableCell className="text-right">
											{COUNT.format(row.calls)}
										</TableCell>
										<TableCell className="text-right">
											{COUNT.format(row.inputTokens)}
										</TableCell>
										<TableCell className="text-right">
											{COUNT.format(row.outputTokens)}
										</TableCell>
										<TableCell className="text-right">
											{usd(row.costNanos)}
										</TableCell>
									</TableRow>
								))}
								<TableRow className="font-semibold">
									<TableCell />
									<TableCell colSpan={6}>Total</TableCell>
									<TableCell className="text-right">
										{usd(monthRows.reduce((sum, r) => sum + r.costNanos, 0))}
									</TableCell>
								</TableRow>
							</Fragment>
						))}
						{rows.length === 0 && (
							<TableRow>
								<TableCell className="text-muted-foreground" colSpan={8}>
									No memory calls recorded yet.
								</TableCell>
							</TableRow>
						)}
					</TableBody>
				</Table>
			)}
		</>
	);
}
