"use client";

import { KIT_SHELF_LIMITS } from "@xolace/backend/shared";
import { Button } from "@xolace/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@xolace/ui/components/dialog";
import { Field, FieldLabel } from "@xolace/ui/components/field";
import { Input } from "@xolace/ui/components/input";
import { PencilIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import type { Need } from "./shelf-model";

/** A new label for a need. Its slug stays, so kits stay under it. */
export function RenameNeedDialog({
	need,
	onRename,
}: {
	need: Need;
	onRename: (label: string) => Promise<boolean>;
}) {
	const [open, setOpen] = useState(false);
	const [label, setLabel] = useState(need.label);
	const [saving, setSaving] = useState(false);
	const next = label.trim();
	const ready = next !== "" && next !== need.label && !saving;

	async function submit(event: FormEvent) {
		event.preventDefault();
		if (!ready) {
			return;
		}
		setSaving(true);
		if (await onRename(next)) {
			setOpen(false);
		}
		setSaving(false);
	}

	return (
		<Dialog
			onOpenChange={(isOpen) => {
				setOpen(isOpen);
				setLabel(need.label);
			}}
			open={open}
		>
			<DialogTrigger
				render={
					<Button
						aria-label={`Rename ${need.label}`}
						size="icon-xs"
						variant="ghost"
					/>
				}
			>
				<PencilIcon />
			</DialogTrigger>
			<DialogContent>
				<form className="flex flex-col gap-6" noValidate onSubmit={submit}>
					<DialogHeader>
						<DialogTitle>Rename “{need.label}”</DialogTitle>
						<DialogDescription>
							Every kit under it stays under it, in the app at once.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor="need-label">Label</FieldLabel>
						<Input
							id="need-label"
							maxLength={KIT_SHELF_LIMITS.needLabelMaxChars}
							onChange={(event) => setLabel(event.target.value)}
							value={label}
						/>
					</Field>
					<DialogFooter>
						<DialogClose render={<Button variant="outline" />}>
							Cancel
						</DialogClose>
						<Button disabled={!ready} type="submit">
							{saving ? "Saving…" : "Rename"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
