import { ESCALATION_NOTES_MAX } from "@xolace/backend/shared";
import { Badge } from "@xolace/ui/components/badge";
import { Button } from "@xolace/ui/components/button";
import { Label } from "@xolace/ui/components/label";
import { Textarea } from "@xolace/ui/components/textarea";
import { CheckIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useState } from "react";

import { formatDateTime } from "@/features/credits/format";

import {
	ACTION_LABEL,
	type AdminEscalation,
	formatConfidence,
	RESPONSE_LABEL,
	REVIEW_LABEL,
	REVIEW_VARIANT,
	SOURCE_LABEL,
	TRIGGER_LABEL,
} from "./labels";

/** Marks the event reviewed with these notes; `true` once it landed. */
export type OnMarkReviewed = (notes: string) => Promise<boolean>;

/**
 * One escalation event (#992): who it was (so staff can find them when a
 * life may depend on it), what the safeguard recorded, what the app did and
 * how the person responded, then the review: the form while it's to
 * review, who and when and their notes once it's done. A review is final.
 */
export function EscalationDetail({
	event,
	onMarkReviewed,
}: {
	event: AdminEscalation;
	onMarkReviewed: OnMarkReviewed;
}) {
	return (
		<div className="flex max-w-3xl flex-col gap-8">
			<div className="flex flex-wrap items-center gap-3">
				<Badge variant={REVIEW_VARIANT[event.review]}>
					{REVIEW_LABEL[event.review]}
				</Badge>
			</div>

			<dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-3">
				<Fact label="Person">
					<ProfileLink id={event.profileId} />
				</Fact>
				<Fact label="Clerk user">
					{event.clerkUserId === undefined ? (
						<span className="text-ink-muted">—</span>
					) : (
						<code>{event.clerkUserId}</code>
					)}
				</Fact>
				{event.sessionId === undefined ? null : (
					<Fact label="Session">
						<code>{event.sessionId}</code>
					</Fact>
				)}
				<Fact label="Raised">{formatDateTime(event.createdAt)}</Fact>
				<Fact label="From">{SOURCE_LABEL[event.source]}</Fact>
				<Fact label="Trigger">{TRIGGER_LABEL[event.triggerType]}</Fact>
				<Fact label="Confidence">
					{formatConfidence(event.triggerConfidence)}
				</Fact>
				<Fact label="Evidence">
					<code className="whitespace-pre-wrap">{event.triggerEvidence}</code>
				</Fact>
				<Fact label="App did">{ACTION_LABEL[event.actionTaken]}</Fact>
				<Fact label="Resources shown">
					{event.resourcesPresented.length === 0 ? (
						<span className="text-ink-muted">None recorded</span>
					) : (
						<ul className="flex flex-col gap-1">
							{event.resourcesPresented.map((label, i) => (
								// Labels can repeat across a list; the order is the key.
								// biome-ignore lint/suspicious/noArrayIndexKey: a fixed list
								<li key={i}>{label}</li>
							))}
						</ul>
					)}
				</Fact>
				<Fact label="They">
					{event.userResponse === undefined ? (
						<span className="text-ink-muted">Not recorded</span>
					) : (
						RESPONSE_LABEL[event.userResponse]
					)}
				</Fact>
				{event.reportId === undefined ? null : (
					<Fact label="Report">
						<Link
							className="text-ink underline underline-offset-4"
							href={`/chat-reports/${event.reportId}`}
						>
							Open the chat report
						</Link>
					</Fact>
				)}
				{event.reviewedAt === undefined ? null : (
					<Fact label="Reviewed">
						{formatDateTime(event.reviewedAt)}
						{event.reviewedBy === undefined ? null : (
							<>
								{" "}
								by <code>{event.reviewedBy}</code>
							</>
						)}
					</Fact>
				)}
				{event.reviewerNotes === undefined ? null : (
					<Fact label="Notes">
						<p className="whitespace-pre-wrap">{event.reviewerNotes}</p>
					</Fact>
				)}
			</dl>

			{event.review === "unreviewed" ? (
				<ReviewForm onMarkReviewed={onMarkReviewed} />
			) : null}
		</div>
	);
}

function ReviewForm({ onMarkReviewed }: { onMarkReviewed: OnMarkReviewed }) {
	const [notes, setNotes] = useState("");
	const [saving, setSaving] = useState(false);
	const overLimit = notes.trim().length > ESCALATION_NOTES_MAX;

	return (
		<form
			className="flex flex-col gap-3"
			onSubmit={async (event) => {
				event.preventDefault();
				setSaving(true);
				await onMarkReviewed(notes);
				setSaving(false);
			}}
		>
			<Label htmlFor="escalation-notes">Review notes (optional)</Label>
			<Textarea
				aria-invalid={overLimit || undefined}
				className="min-h-24"
				id="escalation-notes"
				onChange={(event) => setNotes(event.target.value)}
				placeholder="Was the response right? Anything to change in the safeguard or the resources?"
				value={notes}
			/>
			<p className="text-ink-muted text-sm">
				{overLimit
					? `${ESCALATION_NOTES_MAX} characters at most.`
					: "A review is final: it records you, the time and these notes."}
			</p>
			<div>
				<Button disabled={saving || overLimit} size="sm" type="submit">
					<CheckIcon />
					Mark reviewed
				</Button>
			</div>
		</form>
	);
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
	return (
		<>
			<dt className="text-ink-muted">{label}</dt>
			<dd className="min-w-0 break-words">{children}</dd>
		</>
	);
}

/** The person's admin pages (credits, pieces, gifts), or why there's no one. */
function ProfileLink({ id }: { id: AdminEscalation["profileId"] }) {
	if (id === undefined) {
		return (
			<span className="text-ink-muted">— They deleted their account.</span>
		);
	}
	return (
		<Link
			className="font-mono text-ink underline-offset-4 hover:underline"
			href={`/credits?user=${encodeURIComponent(id)}` as Route}
		>
			{id}
		</Link>
	);
}
