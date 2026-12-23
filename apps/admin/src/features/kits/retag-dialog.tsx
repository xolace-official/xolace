"use client";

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
import { FieldError } from "@xolace/ui/components/field";
import {
	ToggleGroup,
	ToggleGroupItem,
} from "@xolace/ui/components/toggle-group";
import { TagsIcon } from "lucide-react";
import { useState } from "react";
import {
	type Need,
	needLabel,
	needsProblem,
	needsToPick,
	type ShelfKit,
	sameOrder,
} from "./shelf-model";

/** Puts one kit under other needs. Its maker's words aren't touched. */
export function RetagDialog({
	kit,
	needs,
	onSave,
}: {
	kit: ShelfKit;
	needs: Need[];
	onSave: (slugs: string[]) => Promise<boolean>;
}) {
	const [open, setOpen] = useState(false);
	const [picked, setPicked] = useState<string[]>([]);
	const [saving, setSaving] = useState(false);
	const problem = needsProblem(picked);

	const save = async () => {
		setSaving(true);
		if (await onSave(picked)) {
			setOpen(false);
		}
		setSaving(false);
	};

	return (
		<Dialog
			onOpenChange={(next) => {
				setOpen(next);
				if (next) {
					// A slug the team never added can't be shown, so it can't be kept.
					const known = new Set(needs.map((need) => need.slug));
					setPicked(kit.needs.filter((slug) => known.has(slug)));
				}
			}}
			open={open}
		>
			<DialogTrigger
				render={
					<Button
						aria-label={`Change needs of ${kit.name}`}
						size="sm"
						variant="outline"
					/>
				}
			>
				<TagsIcon />
				Needs
			</DialogTrigger>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Needs of “{kit.name}”</DialogTitle>
					<DialogDescription>
						Where people find it on the shelf. It isn't a new version, and the
						change is logged with your name.
					</DialogDescription>
				</DialogHeader>
				<div className="flex flex-col gap-3">
					<ToggleGroup
						aria-label="Needs"
						multiple
						onValueChange={(next) => setPicked(next as string[])}
						value={picked}
					>
						{needsToPick(kit, needs).map((need) => (
							<ToggleGroupItem key={need.slug} value={need.slug}>
								{needLabel({ hidden: !need.active, label: need.label })}
							</ToggleGroupItem>
						))}
					</ToggleGroup>
					<FieldError>{problem}</FieldError>
				</div>
				<DialogFooter>
					<DialogClose render={<Button variant="outline" />}>
						Cancel
					</DialogClose>
					<Button
						disabled={
							problem !== null || saving || sameOrder(picked, kit.needs)
						}
						onClick={save}
					>
						{saving ? "Saving…" : "Save needs"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
