import { Button } from "@xolace/ui/components/button";
import { ChangedLine } from "@/features/make/changed-line";
import type { Change } from "./shelf-model";

/** Save and undo for a list being edited, and who saved it last. */
export function SaveBar({
	change,
	dirty,
	fallback,
	label,
	onReset,
	onSave,
	saving,
}: {
	change?: Change;
	dirty: boolean;
	/** What holds while no admin has saved one. */
	fallback: string;
	label: string;
	onReset: () => void;
	onSave: () => void;
	saving: boolean;
}) {
	const save = saving ? "Saving…" : label;
	return (
		<div className="flex flex-wrap items-center gap-3">
			<Button disabled={!dirty || saving} onClick={onSave}>
				{save}
			</Button>
			{dirty ? (
				<Button disabled={saving} onClick={onReset} variant="outline">
					Undo changes
				</Button>
			) : null}
			<ChangedLine
				fallback={fallback}
				setting={{ updatedAt: change?.at, updatedBy: change?.by }}
			/>
		</div>
	);
}
