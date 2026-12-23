import {
	Field,
	FieldDescription,
	FieldLabel,
} from "@xolace/ui/components/field";
import { Input } from "@xolace/ui/components/input";
import { Textarea } from "@xolace/ui/components/textarea";
import { type ComponentProps, useId } from "react";

/** A labelled input, or a text area with `rows`. */
export function TextField({
	help,
	label,
	onChange,
	rows,
	...input
}: {
	help?: string;
	label: string;
	onChange: (value: string) => void;
	rows?: number;
	value: string;
} & Pick<
	ComponentProps<"input">,
	"max" | "maxLength" | "min" | "placeholder" | "type"
>) {
	const id = useId();
	const { max, min, type, ...text } = input;
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			{rows ? (
				<Textarea
					{...text}
					id={id}
					onChange={(event) => onChange(event.target.value)}
					rows={rows}
				/>
			) : (
				<Input
					{...input}
					id={id}
					onChange={(event) => onChange(event.target.value)}
				/>
			)}
			{help ? <FieldDescription>{help}</FieldDescription> : null}
		</Field>
	);
}
