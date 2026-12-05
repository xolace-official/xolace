import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@xolace/ui/components/table";
import type { ReactNode } from "react";

/** A plain list of rows under a header, or one row saying it is empty. */
export function ListTable({
	head,
	rows,
	empty,
}: {
	head: string[];
	rows: { key: string; cells: ReactNode[] }[];
	empty: string;
}) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					{head.map((label) => (
						<TableHead key={label}>{label}</TableHead>
					))}
				</TableRow>
			</TableHeader>
			<TableBody>
				{rows.length === 0 ? (
					<TableRow>
						<TableCell className="text-ink-muted" colSpan={head.length}>
							{empty}
						</TableCell>
					</TableRow>
				) : (
					rows.map((row) => (
						<TableRow key={row.key}>
							{head.map((label, i) => (
								<TableCell key={label}>{row.cells[i]}</TableCell>
							))}
						</TableRow>
					))
				)}
			</TableBody>
		</Table>
	);
}
