"use client";

import { KIT_REPORT } from "@xolace/backend/shared";
import { Button } from "@xolace/ui/components/button";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "@xolace/ui/components/field";
import { Input } from "@xolace/ui/components/input";
import { Textarea } from "@xolace/ui/components/textarea";
import { useActionState } from "react";

import { KIT_WEB } from "./copy";
import { reportKit } from "./report-action";
import { type ReportFields, WEB_REASONS } from "./report-model";

const COPY = KIT_WEB.report;
const EMPTY: ReportFields = { email: "", note: "", reason: "" };

/**
 * Reports the kit with no account (#1247), folded under one line. Nothing of it
 * is sent to PostHog. React empties a form once its action is done, so what they
 * wrote comes back as the defaults when it didn't go in.
 */
export function ReportForm({ shareId }: { shareId: string }) {
	const [state, submit, sending] = useActionState(
		reportKit.bind(null, shareId),
		{ status: "asking" }
	);
	if (state.status === "sent") {
		return (
			<div className="flex flex-col gap-1" role="status">
				<p className="type-body-strong text-ink">{COPY.sent.title}</p>
				<p>{COPY.sent.body}</p>
			</div>
		);
	}
	const failed = state.status === "failed" ? state : null;
	const fields = failed?.fields ?? EMPTY;
	return (
		<details open={failed !== null || undefined}>
			<summary className="w-fit cursor-pointer text-lavender-text underline">
				{COPY.open}
			</summary>
			<form action={submit} className="pt-5">
				<FieldGroup>
					<FieldSet>
						<FieldLegend variant="label">{COPY.title}</FieldLegend>
						{WEB_REASONS.map((reason) => (
							<label
								className="type-body flex w-fit cursor-pointer items-start gap-3 text-ink"
								key={reason}
							>
								<input
									className="mt-1 size-4 shrink-0 accent-lavender"
									defaultChecked={fields.reason === reason}
									name="reason"
									required
									type="radio"
									value={reason}
								/>
								{COPY.reasons[reason]}
							</label>
						))}
					</FieldSet>
					<Field>
						<FieldLabel htmlFor="report-note">{COPY.note}</FieldLabel>
						<Textarea
							defaultValue={fields.note}
							id="report-note"
							maxLength={KIT_REPORT.noteMaxChars}
							name="note"
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="report-email">{COPY.email}</FieldLabel>
						<Input
							aria-invalid={failed?.why === "email"}
							autoComplete="email"
							defaultValue={fields.email}
							id="report-email"
							maxLength={KIT_REPORT.emailMaxChars}
							name="email"
							type="email"
						/>
						<FieldDescription>{COPY.emailHint}</FieldDescription>
					</Field>
					{failed ? (
						<p className="text-coral-text" role="alert">
							{COPY.failed[failed.why]}
						</p>
					) : null}
					<Button className="w-fit" disabled={sending} type="submit">
						{sending ? COPY.sending : COPY.send}
					</Button>
				</FieldGroup>
			</form>
		</details>
	);
}
