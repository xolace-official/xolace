"use client";

import { KIT_REVIEW } from "@xolace/backend/shared";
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
import { Textarea } from "@xolace/ui/components/textarea";
import { useId } from "react";
import type { Reason } from "./review-model";

/** Why a kit isn't on the shelf, as its maker reads it. */
export interface Why<R extends string = Reason> {
	note: string;
	reason: R | null;
}

/** The choices to pick from, out of a map of what each says. */
export const reasonsOf = <R extends string>(
	labels: Readonly<Record<R, string>>
): { label: string; value: R }[] =>
	(Object.keys(labels) as R[]).map((value) => ({
		label: labels[value],
		value,
	}));

export const NO_WHY: Why = { note: "", reason: null };

const noteNeeded = ({ note, reason }: Why<string>) =>
	reason === "something_else" && note.trim() === "";

/** Whether it tells the maker something; the server refuses it otherwise. */
export const whyComplete = (why: Why) =>
	why.reason !== null && !noteNeeded(why);

/** As the server takes it. */
export const whyArgs = ({ note, reason }: Why) => ({
	note: note.trim() || undefined,
	reason: reason ?? undefined,
});

const NOTE_HELP = {
	maker:
		"Optional. They read it in the app; the push says only that there's news.",
	team: "Optional. It shows on the kit's page here; nobody is notified, so tell whoever entered it.",
} as const;

/** A reason and a note, on every decision that turns a kit down or takes it off (#1244, #1247, #1248). */
export function WhyFields<R extends string>({
	disabled,
	entered,
	label,
	onChange,
	placeholder = "What to change, plainly",
	reasons,
	why,
}: {
	disabled: boolean;
	/** An admin entered the kit, so nobody is told. */
	entered: boolean;
	label: string;
	onChange: (why: Why<R>) => void;
	placeholder?: string;
	reasons: readonly { label: string; value: R }[];
	why: Why<R>;
}) {
	const id = useId();
	return (
		<>
			<Field>
				<FieldLabel htmlFor={`${id}-reason`}>{label}</FieldLabel>
				<Select
					disabled={disabled}
					items={reasons}
					onValueChange={(reason: R | null) =>
						onChange({ note: why.note, reason })
					}
					value={why.reason}
				>
					<SelectTrigger id={`${id}-reason`}>
						<SelectValue
							placeholder={entered ? "Pick why" : "Pick what the maker reads"}
						/>
					</SelectTrigger>
					<SelectContent>
						<SelectGroup>
							{reasons.map((reason) => (
								<SelectItem key={reason.value} value={reason.value}>
									{reason.label}
								</SelectItem>
							))}
						</SelectGroup>
					</SelectContent>
				</Select>
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-note`}>
					{entered ? "Note to the team" : "Note to the maker"}
				</FieldLabel>
				<Textarea
					disabled={disabled}
					id={`${id}-note`}
					maxLength={KIT_REVIEW.noteMaxChars}
					onChange={(event) =>
						onChange({ note: event.target.value, reason: why.reason })
					}
					placeholder={placeholder}
					value={why.note}
				/>
				<FieldDescription>
					{noteNeeded(why)
						? "Say what: this reason tells them nothing by itself."
						: NOTE_HELP[entered ? "team" : "maker"]}
				</FieldDescription>
			</Field>
		</>
	);
}
