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
import { RulesLink } from "../rules/rules-link";
import {
	type Decision,
	REASONS,
	type Reason,
	STEPS,
	type StepId,
} from "./review-model";

const NOTE_HELP = {
	maker:
		"Optional. They read it in the app; the push says only that there's news.",
	team: "Optional. It shows on the kit's page here; nobody is notified, so tell whoever entered it.",
} as const;

/**
 * The four steps, then the decision. Approve waits for every tick; the ticks
 * themselves aren't kept. The other two need a reason, which the maker reads.
 */
export function DecisionCard({
	entered,
	onDecide,
}: {
	entered: boolean;
	onDecide: (decision: Decision) => Promise<boolean>;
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

	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Decision</CardTitle>
				<CardDescription>
					Against the{" "}
					<RulesLink version={KIT_REVIEW.rulesVersion}>
						review rules, version {KIT_REVIEW.rulesVersion}
					</RulesLink>
					. Your decision stands, and records you and the time.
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
								<SelectValue
									placeholder={
										entered ? "Pick why" : "Pick what the maker reads"
									}
								/>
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
						<FieldLabel htmlFor="decision-note">
							{entered ? "Note to the team" : "Note to the maker"}
						</FieldLabel>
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
								: NOTE_HELP[entered ? "team" : "maker"]}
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
