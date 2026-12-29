import {
	Field,
	FieldDescription,
	FieldLabel,
} from "@xolace/ui/components/field";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@xolace/ui/components/select";
import { useId } from "react";

/** A labelled select of one value or none. */
export function AnyOrOne<T extends string>({
	any,
	help,
	label,
	labels,
	onPick,
	value,
}: {
	/** What no value is called. */
	any: string;
	help?: string;
	label: string;
	labels: Record<T, string>;
	onPick: (value: T | undefined) => void;
	value: T | undefined;
}) {
	const id = useId();
	const options: { label: string; value: T | null }[] = [
		{ label: any, value: null },
		...(Object.keys(labels) as T[]).map((key) => ({
			label: labels[key],
			value: key,
		})),
	];
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<Select
				items={options}
				onValueChange={(next) => onPick(next ?? undefined)}
				value={value ?? null}
			>
				<SelectTrigger className="w-full" id={id}>
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					<SelectGroup>
						{options.map((option) => (
							<SelectItem key={option.label} value={option.value}>
								{option.label}
							</SelectItem>
						))}
					</SelectGroup>
				</SelectContent>
			</Select>
			{help ? <FieldDescription>{help}</FieldDescription> : null}
		</Field>
	);
}
