import { ConvexError, type Infer } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { validateDisplayName } from "../lib/displayName";
import { INTAKE_MAX_SELECTIONS } from "../lib/shared";
import type { intakeAnswerValidators } from "../lib/validators";

const MAX_SELECTIONS = INTAKE_MAX_SELECTIONS;

export function requireDisplayName(displayName: string): string {
	const validated = validateDisplayName(displayName);
	if (!validated.ok) {
		throw new ConvexError({
			code: "invalid_display_name",
			message: validated.message,
		});
	}
	return validated.trimmed;
}

export function capSelections(
	field: "weighingOn" | "copingStyle",
	selections: readonly unknown[]
) {
	if (selections.length > MAX_SELECTIONS) {
		throw new ConvexError({
			code: "too_many_selections",
			message: `${field} accepts at most ${MAX_SELECTIONS} options`,
		});
	}
}

export function seriesAnswers(args: {
	acquisitionSource: Infer<typeof intakeAnswerValidators.acquisitionSource>;
	seriesSeen?: Infer<typeof intakeAnswerValidators.seriesSeen>;
	seriesWantInApp?: boolean;
}) {
	if (args.acquisitionSource !== "short_form_video") {
		return { seriesSeen: undefined, seriesWantInApp: undefined };
	}
	if (args.seriesSeen === undefined || args.seriesWantInApp === undefined) {
		throw new ConvexError({
			code: "missing_series_answer",
			message: "Both series answers are required for short-form-video arrivals",
		});
	}
	return { seriesSeen: args.seriesSeen, seriesWantInApp: args.seriesWantInApp };
}

export const findIntake = (
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
) =>
	ctx.db
		.query("intake_responses")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.unique();

export async function finishOnboarding(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	displayName: string
) {
	const prefs = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.unique();
	if (!prefs) {
		throw new ConvexError({
			code: "preferences_not_found",
			message: "Preferences not found",
		});
	}
	await ctx.db.patch("preferences", prefs._id, { displayName });

	await ctx.db.patch("emotional_profiles", profileId, {
		onboardingComplete: true,
		updatedAt: Date.now(),
	});
}
