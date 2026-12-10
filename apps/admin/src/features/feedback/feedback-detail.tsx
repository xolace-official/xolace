import { Badge } from "@xolace/ui/components/badge";
import { Button } from "@xolace/ui/components/button";
import { CheckIcon, RotateCcwIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { formatDateTime } from "@/features/credits/format";

import {
	type AdminFeedback,
	type ContactEmail,
	type FeedbackStatus,
	KIND_LABEL,
	KIND_VARIANT,
	STATUS_LABEL,
	STATUS_VARIANT,
} from "./labels";

/** Sets an item's status; `true` once it landed. */
export type OnSetFeedbackStatus = (status: FeedbackStatus) => Promise<boolean>;

/**
 * One product feedback item (#1066): the full text, its context, the
 * sender (linked to their admin pages), their email only when they said yes
 * to being contacted, and resolve / reopen.
 */
export function FeedbackDetail({
	item,
	email,
	onSetStatus,
}: {
	item: AdminFeedback;
	/** Undefined while Clerk is asked. */
	email: ContactEmail | undefined;
	onSetStatus: OnSetFeedbackStatus;
}) {
	const { context } = item;
	return (
		<div className="flex max-w-3xl flex-col gap-8">
			<div className="flex flex-wrap items-center gap-3">
				<Badge variant={KIND_VARIANT[item.kind]}>{KIND_LABEL[item.kind]}</Badge>
				<Badge variant={STATUS_VARIANT[item.status]}>
					{STATUS_LABEL[item.status]}
				</Badge>
				<StatusAction onSetStatus={onSetStatus} status={item.status} />
			</div>

			{item.text === "" ? (
				<p className="text-ink-muted">
					A flagged chat message: its words are in Stream's moderation queue,
					under message <code>{item.messageId}</code>.
				</p>
			) : (
				<p className="whitespace-pre-wrap text-ink">{item.text}</p>
			)}

			<dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-3">
				<Fact label="Sent">{formatDateTime(item.createdAt)}</Fact>
				<Fact label="Screen">
					<code>{context.route}</code>
				</Fact>
				<Fact label="Platform">{context.platform}</Fact>
				<Fact label="App version">{context.appVersion}</Fact>
				<Fact label="OTA update">{orDash(context.updateId)}</Fact>
				<Fact label="Build">{orDash(context.buildNumber)}</Fact>
				<Fact label="Channel">{orDash(context.channel)}</Fact>
				<Fact label="Theme">{context.themeName}</Fact>
				<Fact label="Sender">
					<ProfileLink id={item.profileId} missing="Deleted their account" />
				</Fact>
				<Fact label="Email">
					<EmailCell email={email} mayContact={item.mayContact} />
				</Fact>
				{item.subjectProfileId === undefined ? null : (
					<Fact label="About">
						<ProfileLink id={item.subjectProfileId} missing="—" />
					</Fact>
				)}
				{item.conversationId === undefined ? null : (
					<Fact label="Conversation">
						<code>{item.conversationId}</code>
					</Fact>
				)}
				{item.resolvedAt === undefined ? null : (
					<Fact label="Resolved">
						{formatDateTime(item.resolvedAt)} by <code>{item.resolvedBy}</code>
					</Fact>
				)}
				{item.reopenedAt === undefined ? null : (
					<Fact label="Reopened">
						{formatDateTime(item.reopenedAt)} by <code>{item.reopenedBy}</code>
					</Fact>
				)}
			</dl>
		</div>
	);
}

function StatusAction({
	status,
	onSetStatus,
}: {
	status: FeedbackStatus;
	onSetStatus: OnSetFeedbackStatus;
}) {
	return status === "new" ? (
		<Button onClick={() => onSetStatus("resolved")} size="sm">
			<CheckIcon />
			Mark resolved
		</Button>
	) : (
		<Button onClick={() => onSetStatus("new")} size="sm" variant="outline">
			<RotateCcwIcon />
			Reopen
		</Button>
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

const orDash = (value: string | undefined) => value ?? "—";

/** The sender's address only when they said yes; never asked for otherwise. */
function EmailCell({
	email,
	mayContact,
}: {
	email: ContactEmail | undefined;
	mayContact: boolean;
}) {
	if (!mayContact) {
		return (
			<span className="text-ink-muted">
				— They didn't agree to be emailed about this.
			</span>
		);
	}
	if (email === undefined) {
		return <span className="text-ink-muted">Asking Clerk…</span>;
	}
	switch (email.status) {
		case "found":
			return (
				<a
					className="text-ink underline-offset-4 hover:underline"
					href={`mailto:${email.address}`}
				>
					{email.address}
				</a>
			);
		case "missing":
			return (
				<span className="text-ink-muted">
					— No verified address on their account.
				</span>
			);
		case "no_sender":
			return (
				<span className="text-ink-muted">— They deleted their account.</span>
			);
		default:
			return (
				<span className="text-ink-muted">
					— Couldn't read it from Clerk. Reload to try again.
				</span>
			);
	}
}

function ProfileLink({
	id,
	missing,
}: {
	id: AdminFeedback["profileId"];
	missing: string;
}) {
	if (id === undefined) {
		return <span className="text-ink-muted">{missing}</span>;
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
