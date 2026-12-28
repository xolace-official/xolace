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
import { type FormEvent, useId, useState } from "react";
import {
	type Announcement,
	announcementOf,
	counterOf,
	type Draft,
	problemIn,
	tooLong,
} from "./announcement-draft";
import { LeaveGuard } from "./leave-guard";
import { PhonePreview } from "./phone-preview";
import { PublishDialog } from "./publish-dialog";
import { TextBox } from "./text-box";

/** What to announce, beside how it will look. The draft stays until it is published. */
export function AnnouncementForm({
	onPublish,
}: {
	onPublish: (announcement: Announcement) => Promise<void>;
}) {
	const id = useId();
	const [draft, setDraft] = useState<Draft>({ text: "", title: "" });
	const [tried, setTried] = useState(false);
	const [asking, setAsking] = useState(false);
	const [publishing, setPublishing] = useState(false);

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

	async function publish() {
		setAsking(false);
		setPublishing(true);
		await onPublish(announcement);
		setPublishing(false);
	}

	return (
		<div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,22.5rem)]">
			<form className="flex flex-col gap-6" noValidate onSubmit={submit}>
				<fieldset disabled={publishing}>
					<FieldGroup>
						<Field data-invalid={titleProblem ? true : undefined}>
							<FieldLabel htmlFor={id}>Title (optional)</FieldLabel>
							<Input
								aria-describedby={`${id}-count ${id}-problem`}
								aria-invalid={titleProblem ? true : undefined}
								id={id}
								onChange={({ target }) =>
									setDraft((now) => ({ ...now, title: target.value }))
								}
								value={draft.title}
							/>
							<FieldDescription id={`${id}-count`}>
								{counterOf("title", announcement.title)}
							</FieldDescription>
							<FieldError id={`${id}-problem`}>{titleProblem}</FieldError>
						</Field>
						<TextBox
							counter={counterOf("text", announcement.text)}
							onChange={(text) => setDraft((now) => ({ ...now, text }))}
							problem={textProblem}
							value={draft.text}
						/>
					</FieldGroup>
				</fieldset>
				<Button className="self-start" disabled={publishing} type="submit">
					Publish
				</Button>
			</form>
			<PhonePreview {...announcement} />
			<PublishDialog
				onOpenChange={setAsking}
				onPublish={publish}
				open={asking}
			/>
			<LeaveGuard active={draft.text !== "" || draft.title !== ""} />
		</div>
	);
}
