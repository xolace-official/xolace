"use client";

import { api } from "@xolace/backend/api";
import { Button } from "@xolace/ui/components/button";
import { Switch } from "@xolace/ui/components/switch";
import { TableCell, TableRow } from "@xolace/ui/components/table";
import { useMutation } from "convex/react";
import { PencilIcon } from "lucide-react";
import { useState } from "react";

import { runAction } from "@/features/content/run-action";

import { QuestionDialog } from "./question-dialog";
import {
	type OpeningQuestion,
	TIME_LABEL,
	TOPIC_LABEL,
} from "./question-model";

export function QuestionRow({ question }: { question: OpeningQuestion }) {
	const save = useMutation(api.admin.openingQuestions.save);
	const setActive = useMutation(api.admin.openingQuestions.setActive);
	const [switching, setSwitching] = useState(false);
	const { active, comeBack, questionId, text, timeOfDay, topic } = question;

	const turn = async (on: boolean) => {
		setSwitching(true);
		await runAction(
			() => setActive({ active: on, questionId }),
			on ? "Question switched on" : "Question switched off"
		);
		setSwitching(false);
	};

	return (
		<TableRow>
			<TableCell className="min-w-64 whitespace-normal font-semibold text-ink">
				{text}
			</TableCell>
			<TableCell className="whitespace-nowrap text-ink-muted">
				{comeBack ? "To come back to" : "Reflect"}
			</TableCell>
			<TableCell className="whitespace-nowrap text-ink-muted">
				{timeOfDay ? TIME_LABEL[timeOfDay] : "Any time"}
			</TableCell>
			<TableCell className="whitespace-nowrap text-ink-muted">
				{topic ? TOPIC_LABEL[topic] : "None"}
			</TableCell>
			<TableCell>
				<Switch
					aria-label={`Ask “${text}”`}
					checked={active}
					disabled={switching}
					onCheckedChange={turn}
				/>
			</TableCell>
			<TableCell>
				<QuestionDialog
					onSave={(words) =>
						runAction(
							() => save({ ...words, active, questionId }),
							"Question saved"
						)
					}
					question={question}
					trigger={
						<Button aria-label={`Edit “${text}”`} size="sm" variant="outline" />
					}
				>
					<PencilIcon />
					Edit
				</QuestionDialog>
			</TableCell>
		</TableRow>
	);
}
