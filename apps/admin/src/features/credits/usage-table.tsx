import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@xolace/ui/components/table";
import { Fragment } from "react";

import { formatMonth, formatTalkMinutes, formatUsd } from "./format";
import { TIER_LABEL, type UsageRow } from "./types";

const COUNT = new Intl.NumberFormat("en-US");
const CENTS_PER_DOLLAR = 100;

/** Rows of one month, in the order they came (free, then Plus). */
function byMonth(rows: readonly UsageRow[]) {
	const months = new Map<string, UsageRow[]>();
	for (const row of rows) {
		const month = months.get(row.month);
		if (month) {
			month.push(row);
		} else {
			months.set(row.month, [row]);
		}
	}
	return [...months];
}

function totalOf(rows: readonly UsageRow[]) {
	return {
		// Each row is already to the cent; add in cents so they stay exact.
		cost:
			rows.reduce(
				(sum, r) => sum + Math.round(r.estimatedCostUsd * CENTS_PER_DOLLAR),
				0
			) / CENTS_PER_DOLLAR,
		minutes: rows.reduce((sum, r) => sum + r.minutes, 0),
		talks: rows.reduce((sum, r) => sum + r.talks, 0),
		unchargedTalks: rows.reduce((sum, r) => sum + r.unchargedTalks, 0),
		unreportedTalks: rows.reduce((sum, r) => sum + r.unreportedTalks, 0),
	};
}

/**
 * Talk usage per UTC month and tier (#971), newest month first, each with
 * a total. The cost is an estimate: about $0.10 a talk minute plus $0.05 a
 * talk, calls under 10 s counted as talks. Unreported talks connected but
 * their end never reached Xolace: they are in no other column.
 */
export function UsageTable({ rows }: { rows: readonly UsageRow[] }) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Month (UTC)</TableHead>
					<TableHead>Tier</TableHead>
					<TableHead className="text-right">Talks</TableHead>
					<TableHead className="text-right">Under 10 s</TableHead>
					<TableHead className="text-right">Talk minutes</TableHead>
					<TableHead className="text-right">Est. cost</TableHead>
					<TableHead className="text-right">Unreported</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{byMonth(rows).map(([month, monthRows]) => {
					const total = totalOf(monthRows);
					return (
						<Fragment key={month}>
							{monthRows.map((row, i) => (
								<TableRow key={row.tier}>
									<TableCell className="font-semibold text-ink">
										{i === 0 ? formatMonth(month) : ""}
									</TableCell>
									<TableCell>{TIER_LABEL[row.tier]}</TableCell>
									<TableCell className="text-right">
										{COUNT.format(row.talks)}
									</TableCell>
									<TableCell className="text-right">
										{COUNT.format(row.unchargedTalks)}
									</TableCell>
									<TableCell className="text-right">
										{formatTalkMinutes(row.minutes)}
									</TableCell>
									<TableCell className="text-right">
										{formatUsd(row.estimatedCostUsd)}
									</TableCell>
									<TableCell className="text-right">
										{COUNT.format(row.unreportedTalks)}
									</TableCell>
								</TableRow>
							))}
							<TableRow className="font-semibold">
								<TableCell />
								<TableCell>Total</TableCell>
								<TableCell className="text-right">
									{COUNT.format(total.talks)}
								</TableCell>
								<TableCell className="text-right">
									{COUNT.format(total.unchargedTalks)}
								</TableCell>
								<TableCell className="text-right">
									{formatTalkMinutes(total.minutes)}
								</TableCell>
								<TableCell className="text-right">
									{formatUsd(total.cost)}
								</TableCell>
								<TableCell className="text-right">
									{COUNT.format(total.unreportedTalks)}
								</TableCell>
							</TableRow>
						</Fragment>
					);
				})}
			</TableBody>
		</Table>
	);
}
