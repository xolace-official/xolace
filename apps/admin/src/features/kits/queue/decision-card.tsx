"use client";

import { KIT_REVIEW } from "@xolace/backend/shared";
import { Button } from "@xolace/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import { Checkbox } from "@xolace/ui/components/checkbox";
import {
	Field,
	FieldContent,
	FieldDescription,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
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
import { CheckIcon, Undo2Icon, XIcon } from "lucide-react";
import { useState } from "react";
import {
	type Decision,
	REASONS,
	type Reason,
	RULES_URL,
	STEPS,
	type StepId,
} from "./review-model";

/**
 * The four steps, then the decision. Approve waits for every tick; the ticks
 * themselves aren't kept. The other two need a reason, which the maker reads.
 */
export function DecisionCard({
	onDecide,
	own,
}: {
	onDecide: (decision: Decision) => Promise<boolean>;
	/** This admin made or entered the kit: the server refuses them too. */
	own: boolean;
}) {
	const [ticked, setTicked] = useState<ReadonlySet<StepId>>(new Set());
	const [reason, setReason] = useState<Reason | null>(null);
	const [note, setNote] = useState("");
	const [saving, setSaving] = useState(false);
	const allTicked = STEPS.every(({ id }) => ticked.has(id));
	const noteNeeded = reason === "something_else" && note.trim() === "";
	const canSendBack = reason !== null && !noteNeeded && !saving;

	async function decide(outcome: Decision["outcome"]) {
		setSaving(true);
		await onDecide({
			note: note.trim() || undefined,
			outcome,
			reason: outcome === "approved" ? undefined : (reason ?? undefined),
		});
		setSaving(false);
	}

	if (own) {
		return (
			<Card size="sm">
				<CardHeader>
					<CardTitle>Decision</CardTitle>
					<CardDescription>
						You made or entered this kit, so another admin decides.
					</CardDescription>
				</CardHeader>
			</Card>
		);
	}

	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Decision</CardTitle>
				<CardDescription>
					Against the{" "}
					<a
						className="underline underline-offset-4"
						href={RULES_URL}
						rel="noreferrer"
						target="_blank"
					>
						review rules, version {KIT_REVIEW.rulesVersion}
					</a>
					. It's final, and records you and the time.
				</CardDescription>
			</CardHeader>
			<CardContent>
				<FieldGroup>
					<FieldSet>
						<FieldLegend variant="label">Checked</FieldLegend>
						{STEPS.map(({ id, label, what }) => (
							<Field key={id} orientation="horizontal">
								<Checkbox
									checked={ticked.has(id)}
									disabled={saving}
									id={`step-${id}`}
									onCheckedChange={(checked) => {
										const next = new Set(ticked);
										if (checked) {
											next.add(id);
										} else {
											next.delete(id);
										}
										setTicked(next);
									}}
								/>
								<FieldContent>
									<FieldLabel htmlFor={`step-${id}`}>{label}</FieldLabel>
									<FieldDescription>{what}</FieldDescription>
								</FieldContent>
							</Field>
						))}
					</FieldSet>
					<Field>
						<FieldLabel htmlFor="decision-reason">
							Reason, unless you approve
						</FieldLabel>
						<Select
							disabled={saving}
							items={REASONS}
							onValueChange={(next) => setReason(next)}
							value={reason}
						>
							<SelectTrigger id="decision-reason">
								<SelectValue placeholder="Pick what the maker reads" />
							</SelectTrigger>
							<SelectContent>
								<SelectGroup>
									{REASONS.map(({ label, value }) => (
										<SelectItem key={value} value={value}>
											{label}
										</SelectItem>
									))}
								</SelectGroup>
							</SelectContent>
						</Select>
					</Field>
					<Field>
						<FieldLabel htmlFor="decision-note">Note to the maker</FieldLabel>
						<Textarea
							disabled={saving}
							id="decision-note"
							maxLength={KIT_REVIEW.noteMaxChars}
							onChange={(event) => setNote(event.target.value)}
							placeholder="What to change, plainly"
							value={note}
						/>
						<FieldDescription>
							{noteNeeded
								? "Say what: this reason tells them nothing by itself."
								: "Optional. They read it in the app; the push says only that there's news."}
						</FieldDescription>
					</Field>
					<div className="flex flex-wrap gap-3">
						<Button
							disabled={!allTicked || saving}
							onClick={() => decide("approved")}
						>
							<CheckIcon />
							Approve
						</Button>
						<Button
							disabled={!canSendBack}
							onClick={() => decide("changes_asked")}
							variant="outline"
						>
							<Undo2Icon />
							Ask for changes
						</Button>
						<Button
							disabled={!canSendBack}
							onClick={() => decide("rejected")}
							variant="outline"
						>
							<XIcon />
							Reject
						</Button>
					</div>
				</FieldGroup>
			</CardContent>
		</Card>
	);
}
