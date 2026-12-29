"use client";

import { api } from "@xolace/backend/api";
import {
	CHAT_REPORT_NOTE_MAX_CHARS,
	hasVisibleText,
} from "@xolace/backend/shared";
import { Button } from "@xolace/ui/components/button";
import { Textarea } from "@xolace/ui/components/textarea";
import { useMutation } from "convex/react";
import { type FormEvent, useState } from "react";
import { whyNotSent } from "@/features/announcements/why-not-sent";
import { formatDateTime } from "@/features/credits/format";
import { Section } from "@/features/credits/section";
import type { Report } from "./report-model";
import { useSend } from "./use-send";

/** What staff tell each other about a report, open or closed. */
export function NotesSection({
	report: { _id: reportId, notes },
}: {
	report: Pick<Report, "_id" | "notes">;
}) {
	const [draft, setDraft] = useState("");
	const { isSending, send } = useSend(
		useMutation(api.admin.chatReports.addNote),
		{
			// It may land late, with another begun since.
			onDone: (_, added) => {
				setDraft((now) => (now.trim() === added.text ? "" : now));
			},
			onFail: (error) => ({
				description: whyNotSent(error),
				kind: "error",
				title: "Couldn't add it",
			}),
		}
	);
	const text = draft.trim();
	const isTooLong = text.length > CHAT_REPORT_NOTE_MAX_CHARS;

	function add(event: FormEvent) {
		event.preventDefault();
		send({ reportId, text });
	}

	return (
		<Section title="Staff notes">
			<p className="text-ink-muted" id="notes-rule">
				Only staff see these, and they can't be changed. Don't copy in what was
				said: the copy above is deleted 30 days after closing. Notes are deleted
				a year after a report is closed.
			</p>
			<ul className="flex flex-col gap-4 empty:hidden">
				{notes.map(({ _id, at, by, text: said }) => (
					<li className="flex flex-col" key={_id}>
						<p className="wrap-anywhere whitespace-pre-wrap" dir="auto">
							{said}
						</p>
						<span className="type-small text-ink-muted">
							By <code>{by}</code>, {formatDateTime(at)}
						</span>
					</li>
				))}
			</ul>
			<form className="flex flex-col items-start gap-3" onSubmit={add}>
				<Textarea
					aria-describedby="notes-rule"
					aria-invalid={isTooLong || undefined}
					aria-label="Staff notes"
					className="min-h-24"
					onChange={({ target }) => setDraft(target.value)}
					readOnly={isSending}
					value={draft}
				/>
				{isTooLong ? (
					<p role="alert">
						{CHAT_REPORT_NOTE_MAX_CHARS.toLocaleString("en-US")} characters at
						most.
					</p>
				) : null}
				<Button
					disabled={isSending || isTooLong || !hasVisibleText(text)}
					focusableWhenDisabled
					type="submit"
					variant="outline"
				>
					Add note
				</Button>
			</form>
		</Section>
	);
}
