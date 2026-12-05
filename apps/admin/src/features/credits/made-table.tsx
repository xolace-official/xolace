import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@xolace/ui/components/table";
import { Fragment } from "react";

import {
	formatCredits,
	formatDay,
	formatTalkMinutes,
	formatUsd,
} from "./format";
import { type PieceDay, TIER_LABEL } from "./types";

const COUNT = new Intl.NumberFormat("en-US");
const CENTS_PER_DOLLAR = 100;

/** The same totals as one day's rows, from any rows. */
function totalOf(rows: readonly PieceDay[]) {
	return {
		// Each row is already to the cent; add in cents so they stay exact.
		cost:
			rows.reduce(
				(sum, r) => sum + Math.round(r.estimatedCostUsd * CENTS_PER_DOLLAR),
				0
			) / CENTS_PER_DOLLAR,
		credits: rows.reduce((sum, r) => sum + r.credits, 0),
		minutesMade: rows.reduce((sum, r) => sum + r.minutesMade, 0),
		pieces: rows.reduce((sum, r) => sum + r.pieces, 0),
		requestedMinutes: rows.reduce((sum, r) => sum + r.requestedMinutes, 0),
	};
}

/** Rows of one day, in the order they came (free, then Plus). */
function byDay(rows: readonly PieceDay[]) {
	const days = new Map<string, PieceDay[]>();
	for (const row of rows) {
		days.set(row.day, [...(days.get(row.day) ?? []), row]);
	}
	return [...days];
}

/**
 * Pieces made per UTC day by tier (#1004), newest first, each day with a
 * total, and a day with none as one row; a 30-day total above.
 */
export function MadeTable({ rows }: { rows: readonly PieceDay[] }) {
	const all = totalOf(rows);
	return (
		<>
			<p className="type-small text-ink-muted">
				Last 30 days: {COUNT.format(all.pieces)} pieces,{" "}
				{formatTalkMinutes(all.minutesMade)} minutes made, {formatUsd(all.cost)}{" "}
				estimated.
			</p>
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead>Day (UTC)</TableHead>
						<TableHead>Tier</TableHead>
						<TableHead className="text-right">Pieces</TableHead>
						<TableHead className="text-right">Minutes made</TableHead>
						<TableHead className="text-right">Credits charged</TableHead>
						<TableHead className="text-right">Est. cost</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{byDay(rows).map(([day, dayRows]) => {
						const total = totalOf(dayRows);
						if (total.pieces === 0) {
							return (
								<TableRow key={day}>
									<TableCell className="font-semibold text-ink">
										{formatDay(day)}
									</TableCell>
									<TableCell className="text-ink-muted" colSpan={5}>
										Nothing made
									</TableCell>
								</TableRow>
							);
						}
						return (
							<Fragment key={day}>
								{dayRows.map((row, i) => (
									<TableRow key={row.tier}>
										<TableCell className="font-semibold text-ink">
											{i === 0 ? formatDay(day) : ""}
										</TableCell>
										<TableCell>{TIER_LABEL[row.tier]}</TableCell>
										<Figures
											cost={row.estimatedCostUsd}
											credits={row.credits}
											minutesMade={row.minutesMade}
											pieces={row.pieces}
										/>
									</TableRow>
								))}
								<TableRow className="font-semibold">
									<TableCell />
									<TableCell>Total</TableCell>
									<Figures {...total} />
								</TableRow>
							</Fragment>
						);
					})}
				</TableBody>
			</Table>
			<p className="type-small text-ink-muted">
				By the maker's tier when the piece was charged. Minutes made are how
				long the pieces came back; the cost is estimated at $0.15 a minute of
				the length chosen, what ElevenLabs bills. Counted from when this view
				shipped; earlier days read as zero.
			</p>
		</>
	);
}

function Figures({
	pieces,
	minutesMade,
	credits,
	cost,
}: {
	pieces: number;
	minutesMade: number;
	credits: number;
	cost: number;
}) {
	return (
		<>
			<TableCell className="text-right">{COUNT.format(pieces)}</TableCell>
			<TableCell className="text-right">
				{formatTalkMinutes(minutesMade)}
			</TableCell>
			<TableCell className="text-right">{formatCredits(credits)}</TableCell>
			<TableCell className="text-right">{formatUsd(cost)}</TableCell>
		</>
	);
}
