"use client";

import { Button } from "@xolace/ui/components/button";
import {
	Sortable,
	SortableContent,
	SortableItem,
	SortableItemHandle,
	SortableOverlay,
} from "@xolace/ui/components/sortable";
import { GripVerticalIcon } from "lucide-react";
import type { ReactNode } from "react";

interface Row {
	/** What follows the handle and the number. */
	body: ReactNode;
	id: string;
	/** Names the row for a screen reader. */
	name: string;
}

/** Numbered rows to put in order: drag the handle, or focus it and use the arrow keys. */
export function SortableRows({
	rows,
	onOrder,
}: {
	rows: Row[];
	onOrder: (ids: string[]) => void;
}) {
	return (
		<Sortable
			getItemValue={(row) => row.id}
			onValueChange={(next) => onOrder(next.map((row) => row.id))}
			value={rows}
		>
			<SortableContent className="flex flex-col gap-2" render={<ol />}>
				{rows.map((row, index) => (
					<SortableItem key={row.id} render={<li />} value={row.id}>
						<RowCard index={index} row={row} />
					</SortableItem>
				))}
			</SortableContent>
			<SortableOverlay>
				{({ value }) => {
					const index = rows.findIndex((row) => row.id === value);
					const dragged = rows[index];
					return dragged ? (
						<SortableItem value={dragged.id}>
							<RowCard index={index} row={dragged} />
						</SortableItem>
					) : null;
				}}
			</SortableOverlay>
		</Sortable>
	);
}

function RowCard({ index, row }: { index: number; row: Row }) {
	return (
		<div className="flex items-center gap-3 rounded-md border-2 border-line in-data-dragging:border-focus bg-surface py-2 pr-2 pl-1 in-data-dragging:shadow-[0_var(--depth-md)_0_var(--line-strong)]">
			<SortableItemHandle
				aria-label={`Move ${row.name}`}
				render={<Button size="icon-xs" variant="ghost" />}
			>
				<GripVerticalIcon />
			</SortableItemHandle>
			<span className="type-small w-5 shrink-0 text-right text-ink-muted tabular-nums">
				{index + 1}
			</span>
			{row.body}
		</div>
	);
}

export function NoRows({ children }: { children: ReactNode }) {
	return (
		<p className="type-small rounded-md border-2 border-line border-dashed bg-surface-sunken px-4 py-6 text-center text-ink-muted">
			{children}
		</p>
	);
}
