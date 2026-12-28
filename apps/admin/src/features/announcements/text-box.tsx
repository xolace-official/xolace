"use client";

import { Button } from "@xolace/ui/components/button";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "@xolace/ui/components/field";
import { Textarea } from "@xolace/ui/components/textarea";
import { LinkIcon } from "lucide-react";
import { useId, useRef } from "react";
import { flushSync } from "react-dom";

const ADDRESS = "https://";

/** The announcement's text, and a button that makes a link of the words selected in it. */
export function TextBox({
	counter,
	onChange,
	problem,
	value,
}: {
	counter: string;
	onChange: (value: string) => void;
	problem: string | null;
	value: string;
}) {
	const id = useId();
	const box = useRef<HTMLTextAreaElement>(null);

	function addLink() {
		const input = box.current;
		if (!input) {
			return;
		}
		const { selectionEnd: end, selectionStart: start } = input;
		const selected = value.slice(start, end);
		const words = selected || "words";
		// Drawn at once: what to type next can be selected only when it is there.
		flushSync(() =>
			onChange(
				`${value.slice(0, start)}[${words}](${ADDRESS})${value.slice(end)}`
			)
		);
		const wordsAt = start + 1;
		const addressAt = wordsAt + words.length + 2;
		input.focus();
		if (selected) {
			input.setSelectionRange(
				addressAt + ADDRESS.length,
				addressAt + ADDRESS.length
			);
		} else {
			input.setSelectionRange(wordsAt, wordsAt + words.length);
		}
	}

	return (
		<Field data-invalid={problem ? true : undefined}>
			<div className="flex items-end justify-between gap-3">
				<FieldLabel htmlFor={id}>Text</FieldLabel>
				<Button onClick={addLink} size="sm" type="button" variant="outline">
					<LinkIcon />
					Add link
				</Button>
			</div>
			<Textarea
				aria-describedby={`${id}-help ${id}-problem`}
				aria-invalid={problem ? true : undefined}
				className="min-h-60"
				id={id}
				onChange={(event) => onChange(event.target.value)}
				ref={box}
				value={value}
			/>
			<FieldDescription id={`${id}-help`}>
				<span className="block">{counter}</span>
				To add a link, select the words and choose Add link, or type
				[words](address).
			</FieldDescription>
			<FieldError id={`${id}-problem`}>{problem}</FieldError>
		</Field>
	);
}
