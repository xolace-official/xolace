"use client";

import { Badge } from "@xolace/ui/components/badge";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import { Switch } from "@xolace/ui/components/switch";
import { OctagonAlertIcon } from "lucide-react";
import { useState } from "react";
import { NewNamedDialog } from "@/features/content/new-named-dialog";
import { RenameNeedDialog } from "./rename-need-dialog";
import { SaveBar } from "./save-bar";
import { type Change, inDraftOrder, type Need, sameOrder } from "./shelf-model";
import { NoRows, SortableRows } from "./sortable-rows";
import { useDraft } from "./use-draft";

const slugOf = (need: Need) => need.slug;

/** The need changed last, whatever changed about it. */
const lastChange = (needs: Need[]): Change | undefined =>
	needs
		.map(({ updatedAt, updatedBy }) => ({ at: updatedAt, by: updatedBy }))
		.sort((a, b) => b.at - a.at)[0];

export interface NeedActions {
	onAdd: (label: string, slug: string) => Promise<boolean>;
	onOrder: (slugs: string[]) => Promise<boolean>;
	onRename: (need: Need, label: string) => Promise<boolean>;
	onShow: (need: Need, active: boolean) => Promise<boolean>;
}

/** The needs people browse by: the shelf's chips, and what a maker picks from. */
export function NeedsCard({
	needs,
	onAdd,
	onOrder,
	onRename,
	onShow,
}: NeedActions & { needs: Need[] }) {
	const { draft, reset, save, saving, setDraft } = useDraft(onOrder);
	const rows = inDraftOrder(needs, draft, slugOf);
	const slugs = rows.map(slugOf);
	return (
		<Card>
			<CardHeader>
				<CardTitle>Needs</CardTitle>
				<CardDescription>
					The chips on the shelf, and what someone making a kit picks from. Name
					a moment (Exams, Can't sleep), never a diagnosis.
				</CardDescription>
			</CardHeader>
			<CardContent className="flex flex-col gap-4">
				{needs.some((need) => need.active) ? null : (
					<p className="flex items-center gap-2">
						<Badge variant="coral">
							<OctagonAlertIcon />
							No need shows
						</Badge>
						<span className="type-small text-ink-muted">
							No one can make a kit until one does.
						</span>
					</p>
				)}
				{rows.length === 0 ? (
					<NoRows>No needs yet.</NoRows>
				) : (
					<SortableRows
						onOrder={setDraft}
						rows={rows.map((need) => ({
							body: <NeedRow need={need} onRename={onRename} onShow={onShow} />,
							id: need.slug,
							name: need.label,
						}))}
					/>
				)}
				<div>
					<NewNamedDialog
						description="It shows on the shelf at once, last. Reorder it after."
						nameLabel="Label"
						namePlaceholder="Can't sleep"
						nameRequired="Every need needs a label."
						noun="need"
						onCreate={onAdd}
						slugHelp="Kits are tagged with it, so it can't change later. The label can."
						slugTaken={(slug) => needs.some((need) => need.slug === slug)}
					/>
				</div>
				<SaveBar
					change={lastChange(needs)}
					dirty={!sameOrder(slugs, needs.map(slugOf))}
					fallback="Empty"
					label="Save order"
					onReset={reset}
					onSave={() => save(slugs)}
					saving={saving}
				/>
			</CardContent>
		</Card>
	);
}

function NeedRow({
	need,
	onRename,
	onShow,
}: Pick<NeedActions, "onRename" | "onShow"> & { need: Need }) {
	const [saving, setSaving] = useState(false);
	return (
		<>
			<span className="flex min-w-0 flex-1 flex-col">
				<span className="type-body-strong truncate text-ink">{need.label}</span>
				<span className="type-small truncate font-mono text-ink-muted">
					{need.slug}
				</span>
			</span>
			{need.active ? null : <Badge>Hidden</Badge>}
			<RenameNeedDialog
				need={need}
				onRename={(label) => onRename(need, label)}
			/>
			<Switch
				aria-label={`Show ${need.label} on the shelf`}
				checked={need.active}
				disabled={saving}
				onCheckedChange={async (active) => {
					setSaving(true);
					await onShow(need, active);
					setSaving(false);
				}}
			/>
		</>
	);
}
