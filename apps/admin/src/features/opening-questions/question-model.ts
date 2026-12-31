import type { api } from "@xolace/backend/api";
import {
	OPENING_QUESTION_MAX_CHARS,
	openingQuestionLine,
} from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";

export type OpeningQuestion = FunctionReturnType<
	typeof api.admin.openingQuestions.list
>[number];

/** What the form edits. Whether it is on is the list's switch. */
export type QuestionWords = Pick<
	OpeningQuestion,
	"text" | "timeOfDay" | "topic"
> & { comeBack: boolean };

/** The hours are `openingTimeAt`'s (`@xolace/backend/shared`). */
export const TIME_LABEL: Record<
	NonNullable<OpeningQuestion["timeOfDay"]>,
	string
> = {
	afternoon: "Afternoon (12:00 to 16:59)",
	evening: "Evening (17:00 to 3:59)",
	morning: "Morning (4:00 to 11:59)",
};

export const TOPIC_LABEL: Record<
	NonNullable<OpeningQuestion["topic"]>,
	string
> = {
	a_loss: "A loss",
	big_change: "A big change",
	family: "Family",
	health: "Health",
	identity: "Identity",
	money: "Money",
	purpose: "Purpose",
	relationships: "Relationships",
	work: "Work",
};

/** The text as it will be saved, how long that is, and why it can't be. */
export function checkText(text: string) {
	const { length, line } = openingQuestionLine(text);
	let problem: string | null = null;
	if (length === 0) {
		problem = "Write the question.";
	} else if (length > OPENING_QUESTION_MAX_CHARS) {
		problem = `Keep it to ${OPENING_QUESTION_MAX_CHARS} characters.`;
	}
	return { length, line, problem };
}
