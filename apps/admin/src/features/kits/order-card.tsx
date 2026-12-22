"use client";

import { Badge } from "@xolace/ui/components/badge";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import { OctagonAlertIcon } from "lucide-react";
import { RetagDialog } from "./retag-dialog";
import { SaveBar } from "./save-bar";
import {
	type Change,
	inDraftOrder,
	makerLine,
	type Need,
	type ShelfKit,
	sameOrder,
} from "./shelf-model";
import { NoRows, SortableRows } from "./sortable-rows";
import { useDraft } from "./use-draft";

const idOf = (kit: ShelfKit) => kit.id;

/** Every kit on the shelf, in the order the app shows them, each with its needs. */
export function OrderCard({
	change,
	kits,
	needs,
	onRetag,
	onSave,
}: {
	change?: Change;
	kits: ShelfKit[];
	needs: Need[];
	onRetag: (kit: ShelfKit, slugs: string[]) => Promise<boolean>;
	onSave: (ids: string[]) => Promise<boolean>;
}) {
	const { draft, reset, save, saving, setDraft } = useDraft(onSave);
	const rows = inDraftOrder(kits, draft, idOf);
	const ids = rows.map(idOf);
	return (
		<Card>
			<CardHeader>
				<CardTitle>Order</CardTitle>
				<CardDescription>
					The order kits show in on every rail and under every need. A kit
					that's new to the shelf comes last until you place it.
				</CardDescription>
			</CardHeader>
			<CardContent className="flex flex-col gap-4">
				{rows.length === 0 ? (
					<NoRows>No kit is on the shelf yet.</NoRows>
				) : (
					<SortableRows
						onOrder={setDraft}
						rows={rows.map((kit) => ({
							body: <KitRow kit={kit} needs={needs} onRetag={onRetag} />,
							id: kit.id,
							name: kit.name,
						}))}
					/>
				)}
				<SaveBar
					change={change}
					dirty={!sameOrder(ids, kits.map(idOf))}
					fallback="Oldest first"
					label="Save order"
					onReset={reset}
					onSave={() => save(ids)}
					saving={saving}
				/>
			</CardContent>
		</Card>
	);
}

function KitRow({
	kit,
	needs,
	onRetag,
}: {
	kit: ShelfKit;
	needs: Need[];
	onRetag: (kit: ShelfKit, slugs: string[]) => Promise<boolean>;
}) {
	const under = needs.filter(
		(need) => need.active && kit.needs.includes(need.slug)
	);
	return (
		<>
			<span className="flex min-w-0 flex-1 flex-col gap-1">
				<span className="type-body-strong truncate text-ink">{kit.name}</span>
				<span className="type-small text-ink-muted">{makerLine(kit)}</span>
				<span className="flex flex-wrap gap-1.5">
					{under.map((need) => (
						<Badge key={need.slug}>{need.label}</Badge>
					))}
					{under.length === 0 ? (
						<Badge variant="coral">
							<OctagonAlertIcon />
							Under no need
						</Badge>
					) : null}
					{kit.placed ? null : <Badge variant="sky">Not placed yet</Badge>}
				</span>
			</span>
			<RetagDialog
				kit={kit}
				needs={needs}
				onSave={(slugs) => onRetag(kit, slugs)}
			/>
		</>
	);
}
