"use client";

import { OPENING_QUESTION_MAX_CHARS } from "@xolace/backend/shared";
import {
	Alert,
	AlertDescription,
	AlertTitle,
} from "@xolace/ui/components/alert";
import { Button } from "@xolace/ui/components/button";
import { Checkbox } from "@xolace/ui/components/checkbox";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@xolace/ui/components/dialog";
import {
	Field,
	FieldContent,
	FieldDescription,
	FieldError,
	FieldGroup,
	FieldLabel,
} from "@xolace/ui/components/field";
import { Textarea } from "@xolace/ui/components/textarea";
import { ShieldAlertIcon } from "lucide-react";
import { type FormEvent, type ReactElement, useState } from "react";

import { AnyOrOne } from "./any-or-one";
import {
	checkText,
	type OpeningQuestion,
	type QuestionWords,
	TIME_LABEL,
	TOPIC_LABEL,
} from "./question-model";

interface FormProps {
	/** Resolves true once saved, false when it couldn't be: the dialog then keeps what was typed. Never rejects. */
	onSave: (words: QuestionWords) => Promise<boolean>;
	/** The question being edited; none for a new one. */
	question?: OpeningQuestion;
}

/** Adds or edits one question, with the rules for its words in sight. */
export function QuestionDialog({
	children,
	trigger,
	...form
}: FormProps & { children: React.ReactNode; trigger: ReactElement }) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger render={trigger}>{children}</DialogTrigger>
			<DialogContent className="max-h-[90dvh] overflow-y-auto">
				<QuestionForm {...form} onSaved={() => setOpen(false)} />
			</DialogContent>
		</Dialog>
	);
}

function QuestionForm({
	onSave,
	onSaved,
	question,
}: FormProps & { onSaved: () => void }) {
	const [text, setText] = useState(question?.text ?? "");
	const [timeOfDay, setTimeOfDay] = useState(question?.timeOfDay);
	const [topic, setTopic] = useState(question?.topic);
	const [comeBack, setComeBack] = useState(question?.comeBack ?? false);
	const [submitted, setSubmitted] = useState(false);
	const [saving, setSaving] = useState(false);
	const { length, line, problem } = checkText(text);
	const shown =
		submitted || length > OPENING_QUESTION_MAX_CHARS ? problem : null;

	const save = async (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		if (saving || problem) {
			return;
		}
		setSaving(true);
		const saved = await onSave(
			comeBack
				? { comeBack, text: line }
				: { comeBack, text: line, timeOfDay, topic }
		);
		setSaving(false);
		if (saved) {
			onSaved();
		}
	};

	return (
		<form className="flex flex-col gap-6" noValidate onSubmit={save}>
			<DialogHeader>
				<DialogTitle>{question ? "Edit question" : "New question"}</DialogTitle>
				<DialogDescription>
					{question
						? "Past reflections keep the words they were written under."
						: "It starts switched off. Switch it on in the list once its words are approved."}
				</DialogDescription>
			</DialogHeader>
			{/* It matters more here than for other openings: an entry refused under one of
			    these gets no second read without the question (`ai/readEntry.ts`, backend). */}
			<Alert variant="coral">
				<ShieldAlertIcon />
				<AlertTitle>Never ask about suicide or self-harm</AlertTitle>
				<AlertDescription>
					No question may invite someone to disclose either, however gently.
					Don't assume a feeling or an event (“When did you start feeling
					invisible?”), and never name the topic for a loss, health or identity.
				</AlertDescription>
			</Alert>
			<FieldGroup>
				<Field data-invalid={shown ? true : undefined}>
					<FieldLabel htmlFor="question-text">Question</FieldLabel>
					<Textarea
						aria-describedby="question-count question-problem"
						aria-invalid={shown ? true : undefined}
						id="question-text"
						onChange={(event) => setText(event.target.value)}
						value={text}
					/>
					<FieldDescription className="tabular-nums" id="question-count">
						{length} of {OPENING_QUESTION_MAX_CHARS} characters
					</FieldDescription>
					<FieldError id="question-problem">{shown}</FieldError>
				</Field>
				<Field orientation="horizontal">
					<Checkbox
						checked={comeBack}
						id="question-come-back"
						onCheckedChange={setComeBack}
					/>
					<FieldContent>
						<FieldLabel htmlFor="question-come-back">
							To come back to
						</FieldLabel>
						<FieldDescription>
							Offered at the end of a reflection, to keep for next time. It can
							wait 14 days, so don't write it about today.
						</FieldDescription>
					</FieldContent>
				</Field>
				{comeBack ? null : (
					<>
						<AnyOrOne
							any="Any time"
							label="Time of day"
							labels={TIME_LABEL}
							onPick={setTimeOfDay}
							value={timeOfDay}
						/>
						<AnyOrOne
							any="No topic"
							help="What people told onboarding. A question with one is only asked for their first reflection."
							label="Topic"
							labels={TOPIC_LABEL}
							onPick={setTopic}
							value={topic}
						/>
					</>
				)}
			</FieldGroup>
			<DialogFooter>
				<DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
				<Button disabled={saving} type="submit">
					{question ? "Save" : "Add question"}
				</Button>
			</DialogFooter>
		</form>
	);
}
