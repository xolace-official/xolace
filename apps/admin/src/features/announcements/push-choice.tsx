import { Checkbox } from "@xolace/ui/components/checkbox";
import {
	Field,
	FieldDescription,
	FieldLabel,
} from "@xolace/ui/components/field";
import { useId } from "react";

/** Whether an announcement also sends a notification (#1322). */
export function PushChoice({
	canPush,
	checked,
	onChange,
}: {
	/** False while Chat v1 is off. */
	canPush: boolean;
	checked: boolean;
	onChange: (checked: boolean) => void;
}) {
	const id = useId();
	if (!canPush) {
		return (
			<FieldDescription>
				Chat is switched off, so nobody gets a notification for this one.
			</FieldDescription>
		);
	}
	return (
		<Field>
			<Field orientation="horizontal">
				<Checkbox
					aria-describedby={`${id}-who`}
					checked={checked}
					id={id}
					onCheckedChange={(next) => onChange(next)}
				/>
				<FieldLabel htmlFor={id}>Send a notification too</FieldLabel>
			</Field>
			<FieldDescription id={`${id}-who`}>
				To everyone with chat notifications on. Someone who muted announcements
				only sees the number on the app go up.
			</FieldDescription>
		</Field>
	);
}
