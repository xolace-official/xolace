import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { localDayKey } from "../streaks/activityLog";
import { profileTimezone } from "../streaks/state";
import { type AgeStatus, ageStatusOn } from "./ageStatus";

export interface AgeSubject {
	profile: Doc<"emotional_profiles">;
	user: Doc<"users">;
}

export function latestDeclaration(ctx: QueryCtx, userId: Doc<"users">["_id"]) {
	return ctx.db
		.query("age_declarations")
		.withIndex("by_user_declared", (q) => q.eq("userId", userId))
		.order("desc")
		.first();
}

export async function userLocalDay(
	ctx: QueryCtx,
	{ profile }: AgeSubject,
	now: number
): Promise<string> {
	return localDayKey(now, await profileTimezone(ctx, profile));
}

export async function effectiveAgeStatus(
	ctx: QueryCtx,
	subject: AgeSubject,
	now: number
): Promise<AgeStatus> {
	const declaration = await latestDeclaration(ctx, subject.user._id);
	return ageStatusOn(
		declaration?.dateOfBirth,
		await userLocalDay(ctx, subject, now)
	);
}
