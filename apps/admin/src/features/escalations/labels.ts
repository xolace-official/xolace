import type { api } from "@xolace/backend/api";
import {
	ESCALATION_ACTION_LABELS,
	ESCALATION_SOURCE_LABELS,
	ESCALATION_TRIGGER_LABELS,
} from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";

/** One event as staff see it (`api.admin.escalations.get`, #992). */
export type AdminEscalation = NonNullable<
	FunctionReturnType<typeof api.admin.escalations.get>
>;
/** One list row (`api.admin.escalations.list`). */
export type EscalationRow = FunctionReturnType<
	typeof api.admin.escalations.list
>["page"][number];
export type EscalationReview = EscalationRow["review"];
type UserResponse = NonNullable<AdminEscalation["userResponse"]>;

export const ESCALATION_REVIEWS = [
	"unreviewed",
	"reviewed",
] as const satisfies readonly EscalationReview[];

/** Shared with the escalation alert, so the email and the page agree. */
export const SOURCE_LABEL = ESCALATION_SOURCE_LABELS;
export const TRIGGER_LABEL = ESCALATION_TRIGGER_LABELS;
export const ACTION_LABEL = ESCALATION_ACTION_LABELS;

export const REVIEW_LABEL = {
	reviewed: "Reviewed",
	unreviewed: "To review",
} as const satisfies Record<EscalationReview, string>;

export const REVIEW_VARIANT = {
	reviewed: "mint",
	unreviewed: "coral",
} as const satisfies Record<EscalationReview, string>;

export const RESPONSE_LABEL = {
	dismissed: "Dismissed the resources",
	engaged: "Used the resources",
	no_response: "Didn't respond",
} as const satisfies Record<UserResponse, string>;

/** "0.91": the safeguard's confidence, as the alert shows it. */
export const formatConfidence = (value: number) => value.toFixed(2);
