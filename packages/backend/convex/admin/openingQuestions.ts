import { ConvexError, type Infer, v } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import { adminMutation, adminQuery } from "../lib/adminAuth";
import { OPENING_QUESTION_MAX_CHARS, openingQuestionLine } from "../lib/shared";
import { FIRST_SET } from "../openingQuestions/firstSet";
import {
	openingTimeValidator,
	openingTopicValidator,
} from "../openingQuestions/validators";
import { ADMIN_LIST_LIMIT } from "./edits";

const questionFieldsValidator = v.object({
	active: v.boolean(),
	text: v.string(),
	timeOfDay: v.optional(openingTimeValidator),
	topic: v.optional(openingTopicValidator),
});

const questionRow = questionFieldsValidator.extend({
	editedBy: v.string(),
	questionId: v.id("opening_questions"),
	updatedAt: v.number(),
});

/** On one line, 1 to 120 characters as a person counts them. */
function checked({
	text,
	...rest
}: Infer<typeof questionFieldsValidator>): Infer<
	typeof questionFieldsValidator
> {
	const { length, line } = openingQuestionLine(text);
	if (length === 0) {
		throw new ConvexError("A question needs its words");
	}
	if (length > OPENING_QUESTION_MAX_CHARS) {
		throw new ConvexError(
			`A question is at most ${OPENING_QUESTION_MAX_CHARS} characters`
		);
	}
	return { ...rest, text: line };
}

const stamp = (ctx: MutationCtx & { identity: { subject: string } }) => ({
	editedBy: ctx.identity.subject,
	updatedAt: Date.now(),
});

/** Every opening question, on or off, the newest first. */
export const list = adminQuery({
	args: {},
	handler: async (ctx) => {
		const questions = await ctx.db
			.query("opening_questions")
			.order("desc")
			.take(ADMIN_LIST_LIMIT);
		return questions.map(({ _creationTime, _id, ...question }) => ({
			...question,
			questionId: _id,
		}));
	},
	returns: v.array(questionRow),
});

export const create = adminMutation({
	args: questionFieldsValidator.fields,
	handler: async (ctx, fields) => {
		await ctx.db.insert("opening_questions", {
			...checked(fields),
			...stamp(ctx),
		});
		return null;
	},
	returns: v.null(),
});

/** Never deleted, only switched off. Past reflections keep the words they showed. */
export const save = adminMutation({
	args: {
		...questionFieldsValidator.fields,
		questionId: v.id("opening_questions"),
	},
	handler: async (ctx, { questionId, ...fields }) => {
		const { active, text, timeOfDay, topic } = checked(fields);
		if (!(await ctx.db.get("opening_questions", questionId))) {
			throw new ConvexError("This question doesn't exist");
		}
		await ctx.db.patch("opening_questions", questionId, {
			active,
			text,
			timeOfDay,
			topic,
			...stamp(ctx),
		});
		return null;
	},
	returns: v.null(),
});

/** On or off alone, so a switch never carries an old copy of the words. */
export const setActive = adminMutation({
	args: { active: v.boolean(), questionId: v.id("opening_questions") },
	handler: async (ctx, { active, questionId }) => {
		if (!(await ctx.db.get("opening_questions", questionId))) {
			throw new ConvexError("This question doesn't exist");
		}
		await ctx.db.patch("opening_questions", questionId, {
			active,
			...stamp(ctx),
		});
		return null;
	},
	returns: v.null(),
});

/** Adds the first set's drafts, all switched off. Only into an empty list, so twice adds them once. */
export const loadFirstSet = adminMutation({
	args: {},
	handler: async (ctx) => {
		if (await ctx.db.query("opening_questions").first()) {
			throw new ConvexError("There are questions here already");
		}
		// The list is newest first, so the last one in is the first one read.
		for (const draft of [...FIRST_SET].reverse()) {
			await ctx.db.insert("opening_questions", {
				...checked({ ...draft, active: false }),
				...stamp(ctx),
			});
		}
		return FIRST_SET.length;
	},
	returns: v.number(),
});
