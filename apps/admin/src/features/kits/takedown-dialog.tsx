"use client";

import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import {
	KIT_TAKEDOWN_REASONS,
	type KitTakedownReason,
} from "@xolace/backend/shared";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@xolace/ui/components/alert-dialog";
import { Button } from "@xolace/ui/components/button";
import { Field, FieldGroup, FieldLabel } from "@xolace/ui/components/field";
import { Input } from "@xolace/ui/components/input";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@xolace/ui/components/select";
import { useMutation } from "convex/react";
import { useId, useState } from "react";
import { runAction } from "@/features/content/run-action";
import { reasonsOf, type Why, WhyFields } from "./queue/why-fields";

const REASONS = reasonsOf(KIT_TAKEDOWN_REASONS);
const WHOLE_KIT = "kit";

interface Blank extends Why<KitTakedownReason> {
	typed: string;
	what: string;
}
const BLANK: Blank = { note: "", reason: null, typed: "", what: WHOLE_KIT };

/**
 * Takes a kit, or one item of it, out of every copy for good (#1248): from its
 * page, or in answer to a report. It stays disabled until the kit's name is typed.
 */
export function TakedownDialog({
	caseId,
	entered,
	items,
	kitId,
	name,
}: {
	/** The report it answers, and upholds. */
	caseId?: Id<"kit_report_cases">;
	/** An admin entered the kit, so there's no maker to tell or pause. */
	entered: boolean;
	items: readonly { itemKey: string; name: string }[];
	kitId: Id<"kits">;
	name: string;
}) {
	const takeDown = useMutation(api.admin.kitTakedowns.takeDown);
	const [form, setForm] = useState(BLANK);
	const id = useId();
	const { note, reason, typed, what } = form;
	const item = items.find(({ itemKey }) => itemKey === what);
	const choices = [
		{ label: "The whole kit", value: WHOLE_KIT },
		...items.map(({ itemKey, name: label }) => ({
			label: `Only “${label}”`,
			value: itemKey,
		})),
	];

	function confirm() {
		if (reason) {
			runAction(
				() =>
					takeDown({
						caseId,
						itemKey: item?.itemKey,
						kitId,
						note: note.trim() || undefined,
						reason,
					}),
				({ reportOpen }) =>
					`“${item?.name ?? name}” taken down${
						reportOpen
							? ". The report is still open: what people get now doesn't have it, so dismiss or uphold it too"
							: ""
					}`
			);
		}
	}

	return (
		<AlertDialog onOpenChange={() => setForm(BLANK)}>
			<AlertDialogTrigger render={<Button variant="destructive" />}>
				Take down
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Take down from “{name}”?</AlertDialogTitle>
					<AlertDialogDescription>
						{item
							? "It goes from every copy people have, for good. If the kit still has it, it's off the shelf until a version without it is approved."
							: "It goes from the shelf and from every copy people have, and its link closes for good. This can't be undone."}{" "}
						{item && caseId
							? "If it was only in an older version, the report stays open for you to decide. "
							: ""}
						Whoever had it is told it's gone, not why.{" "}
						{entered
							? ""
							: "Its maker reads the reason, and their submissions are paused. "}
						This is logged with your name.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<FieldGroup>
					<Field>
						<FieldLabel htmlFor={`${id}-what`}>What to take down</FieldLabel>
						<Select
							items={choices}
							onValueChange={(next) =>
								setForm({ ...form, what: next ?? WHOLE_KIT })
							}
							value={what}
						>
							<SelectTrigger id={`${id}-what`}>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectGroup>
									{choices.map(({ label, value }) => (
										<SelectItem key={value} value={value}>
											{label}
										</SelectItem>
									))}
								</SelectGroup>
							</SelectContent>
						</Select>
					</Field>
					<WhyFields
						disabled={false}
						entered={entered}
						label="Reason"
						onChange={(why) => setForm({ ...form, ...why })}
						placeholder="What was wrong with it, plainly"
						reasons={REASONS}
						why={form}
					/>
					<Field>
						<FieldLabel htmlFor={`${id}-name`}>
							Type the kit's name to confirm: {name}
						</FieldLabel>
						<Input
							autoComplete="off"
							id={`${id}-name`}
							onChange={(event) =>
								setForm({ ...form, typed: event.target.value })
							}
							value={typed}
						/>
					</Field>
				</FieldGroup>
				<AlertDialogFooter>
					<AlertDialogCancel>Keep it</AlertDialogCancel>
					<AlertDialogAction
						disabled={!reason || typed.trim() !== name.trim()}
						onClick={confirm}
						variant="destructive"
					>
						{item ? "Take the item down" : "Take the kit down"}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
