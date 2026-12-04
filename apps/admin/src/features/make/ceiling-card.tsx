"use client";

import { PIECE_CEILING_MINUTES_MAX } from "@xolace/backend/shared";
import { Button } from "@xolace/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@xolace/ui/components/field";
import { Input } from "@xolace/ui/components/input";
import { Progress } from "@xolace/ui/components/progress";
import { cn } from "@xolace/ui/lib/utils";
import { type FormEvent, useState } from "react";

import { ChangedLine } from "./changed-line";
import {
	ATTENTION_SHARE,
	ceilingFrom,
	type MakeSettings,
	MIN_LEFT_MINUTES,
	planWarning,
	usageLine,
	usedShare,
} from "./make-model";

const PERCENT = 100;

/**
 * The monthly ceiling: month to date against it, and a form to raise or
 * lower it, with the ElevenLabs plan's minutes beside it as a warning. It
 * can't be removed. `onSave` resolves true once the new value landed.
 */
export function CeilingCard({
	settings,
	onSave,
}: {
	settings: MakeSettings;
	onSave: (minutes: number) => Promise<boolean>;
}) {
	const [text, setText] = useState(String(settings.ceiling.minutes));
	const [pending, setPending] = useState(false);
	const minutes = ceilingFrom(text);
	const warning = planWarning(
		minutes ?? settings.ceiling.minutes,
		settings.planMinutes
	);
	const share = usedShare(settings);

	async function submit(event: FormEvent) {
		event.preventDefault();
		if (minutes === null || pending) {
			return;
		}
		setPending(true);
		await onSave(minutes);
		setPending(false);
	}

	return (
		<Card>
			<CardHeader>
				<CardTitle>Monthly ceiling</CardTitle>
				<CardDescription>
					Minutes of ElevenLabs music a UTC month: pieces charged plus pieces
					held. Failed and refused pieces give theirs back. Make pauses when
					fewer than {MIN_LEFT_MINUTES} minutes are left.
				</CardDescription>
			</CardHeader>
			<CardContent className="flex flex-col gap-6">
				<Progress
					aria-label="Month to date against the ceiling"
					tone={share >= ATTENTION_SHARE ? "coral" : "mint"}
					value={Math.min(PERCENT, share * PERCENT)}
				>
					<span className="type-body text-ink tabular-nums">
						{usageLine(settings)}
					</span>
				</Progress>
				<form noValidate onSubmit={submit}>
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="ceiling-minutes">
								Ceiling, in minutes
							</FieldLabel>
							<Input
								disabled={pending}
								id="ceiling-minutes"
								inputMode="numeric"
								max={PIECE_CEILING_MINUTES_MAX}
								min={1}
								onChange={(event) => setText(event.target.value)}
								required
								step={1}
								type="number"
								value={text}
							/>
							<FieldDescription
								className={cn(warning.over && "font-semibold text-coral-text")}
							>
								{minutes === null
									? `A whole number from 1 to ${PIECE_CEILING_MINUTES_MAX.toLocaleString("en-US")}. The ceiling can be lowered, never removed.`
									: warning.text}
							</FieldDescription>
						</Field>
						<div className="flex flex-wrap items-center gap-4">
							<Button
								disabled={
									minutes === null ||
									minutes === settings.ceiling.minutes ||
									pending
								}
								type="submit"
							>
								{pending ? "Saving…" : "Save ceiling"}
							</Button>
							<ChangedLine
								fallback="The coded default"
								setting={settings.ceiling}
							/>
						</div>
					</FieldGroup>
				</form>
			</CardContent>
		</Card>
	);
}
