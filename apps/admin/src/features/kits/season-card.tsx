"use client";

import { KIT_SHELF_LIMITS } from "@xolace/backend/shared";
import { Badge } from "@xolace/ui/components/badge";
import { Button } from "@xolace/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import {
	Combobox,
	ComboboxContent,
	ComboboxEmpty,
	ComboboxInput,
	ComboboxItem,
	ComboboxList,
} from "@xolace/ui/components/combobox";
import { OctagonAlertIcon, XIcon } from "lucide-react";
import { SaveBar } from "./save-bar";
import { type SeasonKit, type Shelf, sameOrder } from "./shelf-model";
import { NoRows, SortableRows } from "./sortable-rows";
import { useDraft } from "./use-draft";

const MAX = KIT_SHELF_LIMITS.kitsPerRail;
const idOf = (kit: SeasonKit) => kit.id;

/** The season's pick: the kits Explore's section and the shelf's first rail show. */
export function SeasonCard({
	shelf,
	onSave,
}: {
	shelf: Pick<Shelf, "kits" | "season" | "section">;
	onSave: (ids: string[]) => Promise<boolean>;
}) {
	const { draft, reset, save, saving, setDraft } = useDraft(onSave);
	const saved = shelf.season.kits.map(idOf);
	const known = new Map<string, SeasonKit>([
		...shelf.season.kits.map((kit) => [kit.id, kit] as const),
		...shelf.kits.map(
			({ id, name }) => [id, { id, name, onShelf: true }] as const
		),
	]);
	// One added to the draft can leave the shelf before it's saved.
	const rows = (draft ?? saved).flatMap((id) => known.get(id) ?? []);
	const ids = rows.map(idOf);
	const toAdd = shelf.kits
		.filter((kit) => !ids.includes(kit.id))
		.map((kit) => ({ id: kit.id, label: kit.name }));
	return (
		<Card>
			<CardHeader>
				<CardTitle>Season's pick</CardTitle>
				<CardDescription>
					Up to {MAX} kits, first on the shelf and in Explore's section. With
					none, the section shows the shelf in order.
					{shelf.section ? "" : " Nothing shows until the section has a title."}
				</CardDescription>
			</CardHeader>
			<CardContent className="flex flex-col gap-4">
				{rows.length === 0 ? (
					<NoRows>No kit picked for this season.</NoRows>
				) : (
					<SortableRows
						onOrder={setDraft}
						rows={rows.map((kit) => ({
							body: (
								<PickedKit
									kit={kit}
									onRemove={() => setDraft(ids.filter((id) => id !== kit.id))}
								/>
							),
							id: kit.id,
							name: kit.name,
						}))}
					/>
				)}
				{ids.length < MAX ? (
					<Combobox<{ id: string; label: string }>
						items={toAdd}
						onValueChange={(kit) => {
							if (kit) {
								setDraft([...ids, kit.id]);
							}
						}}
						value={null}
					>
						<ComboboxInput
							aria-label="Add a kit to the season's pick"
							className="w-full"
							placeholder="Add a kit from the shelf…"
						/>
						<ComboboxContent>
							<ComboboxEmpty>Nothing matches.</ComboboxEmpty>
							<ComboboxList>
								{(kit: { id: string; label: string }) => (
									<ComboboxItem key={kit.id} value={kit}>
										{kit.label}
									</ComboboxItem>
								)}
							</ComboboxList>
						</ComboboxContent>
					</Combobox>
				) : null}
				<SaveBar
					change={shelf.season.change}
					dirty={!sameOrder(ids, saved)}
					fallback="No pick"
					label="Save pick"
					onReset={reset}
					onSave={() => save(ids)}
					saving={saving}
				/>
			</CardContent>
		</Card>
	);
}

function PickedKit({
	kit,
	onRemove,
}: {
	kit: SeasonKit;
	onRemove: () => void;
}) {
	return (
		<>
			<span className="type-body-strong min-w-0 flex-1 truncate text-ink">
				{kit.name}
			</span>
			{kit.onShelf ? null : (
				<Badge variant="coral">
					<OctagonAlertIcon />
					Off the shelf
				</Badge>
			)}
			<Button
				aria-label={`Remove ${kit.name}`}
				onClick={onRemove}
				size="icon-xs"
				variant="ghost"
			>
				<XIcon />
			</Button>
		</>
	);
}
