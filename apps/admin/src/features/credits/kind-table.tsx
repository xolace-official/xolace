import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@xolace/ui/components/table";

import { formatDay } from "./format";

const COUNT = new Intl.NumberFormat("en-US");

/**
 * Counts per day by kind, only the days that had any, newest first, with
 * each day's total.
 */
export function KindTable<K extends string>({
	rows,
	kinds,
	labels,
	empty,
}: {
	rows: readonly ({ day: string } & Record<K, number>)[];
	/** The columns, in order. */
	kinds: readonly K[];
	labels: Record<K, string>;
	empty: string;
}) {
	const days = rows
		.map((row) => ({
			row,
			total: kinds.reduce((sum, kind) => sum + row[kind], 0),
		}))
		.filter(({ total }) => total > 0);
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Day (UTC)</TableHead>
					{kinds.map((kind) => (
						<TableHead className="text-right" key={kind}>
							{labels[kind]}
						</TableHead>
					))}
					<TableHead className="text-right">Total</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{days.length === 0 ? (
					<TableRow>
						<TableCell className="text-ink-muted" colSpan={kinds.length + 2}>
							{empty}
						</TableCell>
					</TableRow>
				) : (
					days.map(({ row, total }) => (
						<TableRow key={row.day}>
							<TableCell className="font-semibold text-ink">
								{formatDay(row.day)}
							</TableCell>
							{kinds.map((kind) => (
								<TableCell className="text-right" key={kind}>
									{COUNT.format(row[kind])}
								</TableCell>
							))}
							<TableCell className="text-right font-semibold">
								{COUNT.format(total)}
							</TableCell>
						</TableRow>
					))
				)}
			</TableBody>
		</Table>
	);
}
