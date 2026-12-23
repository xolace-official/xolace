import { Field, FieldLabel } from "@xolace/ui/components/field";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@xolace/ui/components/select";
import { useId } from "react";

/** A labelled select of a few fixed options. */
export function PickField<T extends string>({
	label,
	onPick,
	options,
	value,
}: {
	label: string;
	onPick: (value: T) => void;
	options: readonly { label: string; value: T }[];
	value: T;
}) {
	const id = useId();
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<Select
				items={options}
				onValueChange={(next) => next && onPick(next)}
				value={value}
			>
				<SelectTrigger className="w-full" id={id}>
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					<SelectGroup>
						{options.map((option) => (
							<SelectItem key={option.value} value={option.value}>
								{option.label}
							</SelectItem>
						))}
					</SelectGroup>
				</SelectContent>
			</Select>
		</Field>
	);
}
