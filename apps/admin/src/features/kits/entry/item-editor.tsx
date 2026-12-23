import { KIT_LIMITS } from "@xolace/backend/shared";
import { Button } from "@xolace/ui/components/button";
import { FieldGroup } from "@xolace/ui/components/field";
import { ArrowDownIcon, ArrowUpIcon, XIcon } from "lucide-react";
import type { Content, ItemDraft } from "./entry-model";
import { ItemOpens } from "./item-opens";
import { TextField } from "./text-field";

const FIELD = KIT_LIMITS.itemFieldMaxChars;

/** One item, in the order the app draws it. */
export function ItemEditor({
	at,
	content,
	count,
	item,
	onChange,
	onMove,
	onRemove,
}: {
	at: number;
	content: Content;
	count: number;
	item: ItemDraft;
	onChange: (change: Partial<ItemDraft>) => void;
	onMove: (by: -1 | 1) => void;
	onRemove: () => void;
}) {
	return (
		<fieldset
			aria-label={`Item ${at + 1}`}
			className="flex flex-col gap-5 rounded-md border-2 border-line p-5"
		>
			<div className="flex items-center gap-2">
				<span className="type-eyebrow flex-1 text-ink-muted">
					Item {at + 1}
				</span>
				<Button
					aria-label="Move up"
					disabled={at === 0}
					onClick={() => onMove(-1)}
					size="icon-xs"
					variant="ghost"
				>
					<ArrowUpIcon />
				</Button>
				<Button
					aria-label="Move down"
					disabled={at === count - 1}
					onClick={() => onMove(1)}
					size="icon-xs"
					variant="ghost"
				>
					<ArrowDownIcon />
				</Button>
				<Button
					aria-label="Remove"
					disabled={count <= KIT_LIMITS.itemsMin}
					onClick={onRemove}
					size="icon-xs"
					variant="ghost"
				>
					<XIcon />
				</Button>
			</div>
			<FieldGroup>
				<ItemOpens content={content} item={item} onChange={onChange} />
				<TextField
					label="Item name"
					maxLength={FIELD}
					onChange={(name) => onChange({ name })}
					value={item.name}
				/>
				<TextField
					label="When to use it"
					maxLength={FIELD}
					onChange={(whenToUse) => onChange({ whenToUse })}
					value={item.whenToUse}
				/>
				<TextField
					help={`Optional, up to ${KIT_LIMITS.stepsMax}.`}
					label="Steps, one a line"
					onChange={(steps) => onChange({ steps })}
					rows={3}
					value={item.steps}
				/>
				<TextField
					help="Optional."
					label="How to tell it's helping"
					maxLength={FIELD}
					onChange={(howToTell) => onChange({ howToTell })}
					value={item.howToTell}
				/>
				<TextField
					help="Optional. Shown as the maker's own words."
					label="Note"
					maxLength={KIT_LIMITS.noteMaxChars}
					onChange={(note) => onChange({ note })}
					rows={2}
					value={item.note}
				/>
			</FieldGroup>
		</fieldset>
	);
}
