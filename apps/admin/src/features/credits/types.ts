import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";

// Admin's view of credits (`api.admin.credits`, #971).

/** One user's credits, as `userCredits` returns it for a user it found. */
export type UserCredits = NonNullable<
	FunctionReturnType<typeof api.admin.credits.userCredits>
>;
export type ActivityEntry = UserCredits["activity"][number];
export type ActivityKind = ActivityEntry["kind"];
export type FlaggedUser = FunctionReturnType<
	typeof api.admin.credits.flaggedUsers
>[number];
export type UsageRow = FunctionReturnType<
	typeof api.admin.credits.talkUsage
>[number];

/** What each activity entry is, worded as the app words it (#970). */
export const KIND_LABEL: Record<ActivityKind, string> = {
	goodwill: "Goodwill",
	other: "Adjustment",
	pack: "Credit pack",
	packRefund: "Pack refunded",
	piece: "Made a piece",
	plusEnded: "Xolace+ ended",
	plusStarted: "Xolace+ started",
	refill: "Monthly refill",
	talk: "Talk",
};

export const TIER_LABEL: Record<UsageRow["tier"], string> = {
	free: "Free",
	plus: "Xolace+",
};
