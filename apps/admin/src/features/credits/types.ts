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
	gift: "Gift claimed",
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

/** Piece usage (`api.admin.pieces.usage`, #1004). */
export type PieceUsage = FunctionReturnType<typeof api.admin.pieces.usage>;
export type PieceDay = PieceUsage["days"][number];
export type FailureDay = PieceUsage["failures"][number];
export type RefusalDay = PieceUsage["refusals"][number];
/** One of a maker's ready pieces: facts and its title only. */
export type MakerPiece = FunctionReturnType<
	typeof api.admin.pieces.makerPieces
>[number];

/** Why a piece failed (#998), as staff read it. */
export const FAILURE_LABEL: Record<FailureKind, string> = {
	provider: "ElevenLabs error",
	storage: "Storage",
	swept: "Released by the sweep",
	timeout: "Timeout",
};

type FailureKind = Exclude<keyof FailureDay, "day">;
type RefusalKind = Exclude<keyof RefusalDay, "day">;

/** Failure kinds in the order staff read them. */
export const FAILURE_KINDS: FailureKind[] = [
	"provider",
	"timeout",
	"storage",
	"swept",
];

/** Refusal kinds in the order staff read them. */
export const REFUSAL_KINDS: RefusalKind[] = [
	"crisis",
	"content",
	"names",
	"harmful",
	"unavailable",
];

/** Why words were turned away (#999), as staff read it. Never the words. */
export const REFUSAL_LABEL: Record<RefusalKind, string> = {
	content: "Xolace content",
	crisis: "Crisis",
	harmful: "ElevenLabs harmful",
	names: "ElevenLabs name/lyrics",
	unavailable: "Check unavailable",
};

/** Where a piece was started (#1010). */
export const ORIGIN_LABEL: Record<MakerPiece["origin"], string> = {
	kindling: "Kindling",
	kit: "Support kit",
	make: "Make tab",
};

export const TIER_LABEL: Record<UsageRow["tier"], string> = {
	free: "Free",
	plus: "Xolace+",
};
