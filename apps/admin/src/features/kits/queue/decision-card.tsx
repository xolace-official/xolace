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
import { CheckIcon, Undo2Icon, XIcon } from "lucide-react";
import { useState } from "react";
import { RulesLink } from "../rules/rules-link";
import { type Decision, REASONS, STEPS, type StepId } from "./review-model";
import {
	NO_WHY,
	type Why,
	WhyFields,
	whyArgs,
	whyComplete,
} from "./why-fields";

/**
 * The four steps, then the decision. Approve waits for every tick; the ticks
 * themselves aren't kept. The other two need a reason, which the maker reads.
 */
export function DecisionCard({
	entered,
	linkOnly,
	onDecide,
}: {
	entered: boolean;
	/** A delisted kit's fix, for its link and not the shelf (#1247). */
	linkOnly: boolean;
	onDecide: (decision: Decision) => Promise<boolean>;
}) {
	const [ticked, setTicked] = useState<ReadonlySet<StepId>>(new Set());
	const [why, setWhy] = useState<Why>(NO_WHY);
	const [saving, setSaving] = useState(false);
	const allTicked = STEPS.every(({ id }) => ticked.has(id));
	const canSendBack = whyComplete(why) && !saving;

	async function decide(outcome: Decision["outcome"]) {
		setSaving(true);
		await onDecide({
			...whyArgs(outcome === "approved" ? { ...why, reason: null } : why),
			outcome,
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
				{linkOnly ? (
					<CardDescription>
						Its maker can't put it on the shelf. Approving it opens its link
						again and nothing more.
					</CardDescription>
				) : null}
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
					<WhyFields
						disabled={saving}
						entered={entered}
						label="Reason, unless you approve"
						onChange={setWhy}
						reasons={REASONS}
						why={why}
					/>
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
