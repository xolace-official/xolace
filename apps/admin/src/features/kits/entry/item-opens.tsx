import { KIT_LIMITS, KIT_TIMER_MINUTES } from "@xolace/backend/shared";
import {
	Combobox,
	ComboboxContent,
	ComboboxEmpty,
	ComboboxInput,
	ComboboxItem,
	ComboboxList,
} from "@xolace/ui/components/combobox";
import { Field, FieldLabel } from "@xolace/ui/components/field";
import { useId } from "react";
import { kindLabel } from "../queue/item-label";
import { contentFor } from "./entry-args";
import { type Content, ENTRY_KINDS, type ItemDraft } from "./entry-model";
import { PickField } from "./pick-field";
import { TextField } from "./text-field";

const KINDS = ENTRY_KINDS.map((kind) => ({
	label: kindLabel({ kind }),
	value: kind,
}));

const ACTIONS = [
	{ label: "Nothing, just words", value: "none" },
	{ label: "Starts a timer", value: "timer" },
	{ label: "Reaches out to someone", value: "reach_out" },
] as const satisfies { label: string; value: ItemDraft["action"] }[];

type Change = (change: Partial<ItemDraft>) => void;

/** What an item is, and what it opens or does. */
export function ItemOpens({
	content,
	item,
	onChange,
}: {
	content: Content;
	item: ItemDraft;
	onChange: Change;
}) {
	const options = contentFor(item.kind, content);
	return (
		<div className="grid gap-5 md:grid-cols-2">
			<PickField
				label="What it is"
				// A key is one kind's: it means nothing to another.
				onPick={(kind) => onChange({ contentKey: "", kind })}
				options={KINDS}
				value={item.kind}
			/>
			{options ? (
				<ContentField item={item} onChange={onChange} options={options} />
			) : null}
			{item.kind === "plain" ? (
				<PickField
					label="What it does"
					onPick={(action) => onChange({ action })}
					options={ACTIONS}
					value={item.action}
				/>
			) : null}
			{item.kind === "plain" && item.action === "timer" ? (
				<TextField
					label="Minutes"
					max={KIT_TIMER_MINUTES.max}
					min={KIT_TIMER_MINUTES.min}
					onChange={(minutes) => onChange({ minutes })}
					type="number"
					value={item.minutes}
				/>
			) : null}
			{item.kind === "plain" && item.action === "reach_out" ? (
				<TextField
					label="Who to reach out to"
					maxLength={KIT_LIMITS.itemFieldMaxChars}
					onChange={(slot) => onChange({ slot })}
					placeholder="someone who makes you laugh"
					value={item.slot}
				/>
			) : null}
		</div>
	);
}

type Option = Content[keyof Content][number];

function ContentField({
	item,
	onChange,
	options,
}: {
	item: ItemDraft;
	onChange: Change;
	options: Option[];
}) {
	const id = useId();
	return (
		<Field>
			<FieldLabel htmlFor={id}>What it opens</FieldLabel>
			<Combobox<Option>
				isItemEqualToValue={(a, b) => a.key === b.key}
				items={options}
				itemToStringLabel={({ name }) => name}
				onValueChange={(next) =>
					onChange({
						contentKey: next?.key ?? "",
						...(next && !item.name.trim() ? { name: next.name } : {}),
					})
				}
				value={options.find(({ key }) => key === item.contentKey) ?? null}
			>
				<ComboboxInput className="w-full" id={id} placeholder="Find it…" />
				<ComboboxContent>
					<ComboboxEmpty>Nothing matches.</ComboboxEmpty>
					<ComboboxList>
						{(option: Option) => (
							<ComboboxItem key={option.key} value={option}>
								{option.name}
							</ComboboxItem>
						)}
					</ComboboxList>
				</ComboboxContent>
			</Combobox>
		</Field>
	);
}
