"use client";

import { Button } from "@xolace/ui/components/button";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldGroup,
	FieldLabel,
} from "@xolace/ui/components/field";
import { Input } from "@xolace/ui/components/input";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import {
	type Announcement,
	announcementOf,
	counterOf,
	type Draft,
	problemIn,
	tooLong,
} from "./announcement-draft";
import { AskDialog, type Question } from "./ask-dialog";
import { LeaveGuard } from "./leave-guard";
import { PhonePreview } from "./phone-preview";
import { TextBox } from "./text-box";

/** What the form says where a new announcement and an edit differ. */
export interface FormWords {
	/** Asked before it is sent. */
	ask: Question;
	/** Asked before what was typed is lost. */
	leave: Question;
	/** On the button that sends it. */
	send: string;
}

/** What to announce, beside how it will look. The draft stays until it is sent. */
export function AnnouncementForm({
	canSend = true,
	children,
	draft,
	isChanged,
	onChange,
	onSend,
	options,
	words,
}: {
	canSend?: boolean;
	/** What to know before going on writing. */
	children?: ReactNode;
	draft: Draft;
	/** Something was typed that leaving would lose. */
	isChanged: boolean;
	onChange: (change: Partial<Draft>) => void;
	onSend: (announcement: Announcement) => Promise<void>;
	/** What else to choose, below the text. */
	options?: ReactNode;
	words: FormWords;
}) {
	const id = useId();
	const [tried, setTried] = useState(false);
	const [asking, setAsking] = useState(false);
	const [sending, setSending] = useState(false);
	if (asking && !canSend) {
		// What it asked about can't be sent any more, and it must not ask again by itself later.
		setAsking(false);
	}

	const announcement = announcementOf(draft);
	const titleProblem = tooLong("title", announcement.title);
	const textProblem =
		tooLong("text", announcement.text) ??
		(tried ? problemIn(announcement) : null);

	function submit(event: FormEvent) {
		event.preventDefault();
		setTried(true);
		if (!(titleProblem || textProblem || problemIn(announcement))) {
			setAsking(true);
		}
	}

	async function send() {
		setAsking(false);
		setSending(true);
		await onSend(announcement);
		setSending(false);
	}

	return (
		<div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,22.5rem)]">
			<form className="flex flex-col gap-6" noValidate onSubmit={submit}>
				{children}
				<fieldset disabled={sending}>
					<FieldGroup>
						<Field data-invalid={titleProblem ? true : undefined}>
							<FieldLabel htmlFor={id}>Title (optional)</FieldLabel>
							<Input
								aria-describedby={`${id}-count ${id}-problem`}
								aria-invalid={titleProblem ? true : undefined}
								id={id}
								onChange={({ target }) => onChange({ title: target.value })}
								value={draft.title}
							/>
							<FieldDescription id={`${id}-count`}>
								{counterOf("title", announcement.title)}
							</FieldDescription>
							<FieldError id={`${id}-problem`}>{titleProblem}</FieldError>
						</Field>
						<TextBox
							counter={counterOf("text", announcement.text)}
							onChange={(text) => onChange({ text })}
							problem={textProblem}
							value={draft.text}
						/>
						{options}
					</FieldGroup>
				</fieldset>
				<Button
					className="self-start"
					disabled={sending || !canSend}
					type="submit"
				>
					{words.send}
				</Button>
			</form>
			<PhonePreview {...announcement} />
			<AskDialog
				onAct={send}
				onOpenChange={setAsking}
				open={asking}
				question={words.ask}
			/>
			<LeaveGuard active={isChanged} question={words.leave} />
		</div>
	);
}
