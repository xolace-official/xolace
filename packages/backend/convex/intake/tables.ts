import { defineTable } from "convex/server";
import { v } from "convex/values";
import { intakeRowAnswerValidators } from "../lib/validators";

export const intakeTables = {
	intake_responses: defineTable({
		completedAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),

		intakeVersion: v.number(),

		...intakeRowAnswerValidators,
	}).index("by_profile", ["emotionalProfileId"]),
};
