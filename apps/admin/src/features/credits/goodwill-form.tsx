"use client";

import {
	GOODWILL_MAX_CREDITS,
	GOODWILL_REASON_MAX_CHARS,
} from "@xolace/backend/shared";
import { Button } from "@xolace/ui/components/button";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@xolace/ui/components/field";
import { Input } from "@xolace/ui/components/input";
import { Textarea } from "@xolace/ui/components/textarea";
import { type FormEvent, useState } from "react";

import { talkMinutesOf } from "./format";

const DIGITS = /^\d+$/;

export interface GoodwillGrant {
	credits: number;
	reason: string;
	requestId: string;
}

/** A whole number of credits from 1 to the cap, or null. */
function creditsFrom(text: string): number | null {
	if (!DIGITS.test(text.trim())) {
		return null;
	}
	const credits = Number(text);
	return credits >= 1 && credits <= GOODWILL_MAX_CREDITS ? credits : null;
}

/**
 * Grant a user goodwill credits: how many and why, both required. They go
 * to purchased credits, so they never expire. Both fields are locked while
 * a grant is pending, so one landing never clears newer edits. One request id per grant:
 * kept after a failure so resending can't grant twice, renewed once one
 * lands or the grant is edited. `onGrant` resolves true when it landed.
 */
export function GoodwillForm({
	onGrant,
}: {
	onGrant: (grant: GoodwillGrant) => Promise<boolean>;
}) {
	const [creditsText, setCreditsText] = useState("");
	const [reason, setReason] = useState("");
	const [pending, setPending] = useState(false);
	const [requestId, setRequestId] = useState(() => crypto.randomUUID());

	const credits = creditsFrom(creditsText);
	const trimmed = reason.trim();
	const ready = credits !== null && trimmed.length > 0;

	async function submit(event: FormEvent) {
		event.preventDefault();
		if (credits === null || trimmed.length === 0 || pending) {
			return;
		}
		setPending(true);
		const landed = await onGrant({ credits, reason: trimmed, requestId });
		setPending(false);
		if (landed) {
			setCreditsText("");
			setReason("");
			setRequestId(crypto.randomUUID());
		}
	}

	return (
		<form noValidate onSubmit={submit}>
			<FieldGroup>
				<Field>
					<FieldLabel htmlFor="goodwill-credits">Credits</FieldLabel>
					<Input
						disabled={pending}
						id="goodwill-credits"
						inputMode="numeric"
						max={GOODWILL_MAX_CREDITS}
						min={1}
						onChange={(event) => {
							setCreditsText(event.target.value);
							setRequestId(crypto.randomUUID());
						}}
						placeholder="600"
						required
						step={1}
						type="number"
						value={creditsText}
					/>
					<FieldDescription>
						{credits === null
							? `A whole number from 1 to ${GOODWILL_MAX_CREDITS.toLocaleString("en-US")} (60 talk minutes). 1 credit is 1 talk second.`
							: `${talkMinutesOf(credits)}, added to purchased credits: they never expire.`}
					</FieldDescription>
				</Field>
				<Field>
					<FieldLabel htmlFor="goodwill-reason">Reason</FieldLabel>
					<Textarea
						disabled={pending}
						id="goodwill-reason"
						maxLength={GOODWILL_REASON_MAX_CHARS}
						onChange={(event) => {
							setReason(event.target.value);
							setRequestId(crypto.randomUUID());
						}}
						placeholder="What happened, and why Xolace is making it up"
						required
						value={reason}
					/>
					<FieldDescription>
						Kept with the grant for other staff. The user sees only “Goodwill”.
					</FieldDescription>
				</Field>
				<div>
					<Button disabled={!ready || pending} type="submit">
						{pending ? "Granting…" : "Grant credits"}
					</Button>
				</div>
			</FieldGroup>
		</form>
	);
}
