import type { api } from "@xolace/backend/api";
import { PRODUCT_FEEDBACK_KIND_LABELS } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";

/** One item as staff see it (`api.admin.productFeedback.get`, #1066). */
export type AdminFeedback = NonNullable<
	FunctionReturnType<typeof api.admin.productFeedback.get>
>;
/** One list row (`api.admin.productFeedback.list`). */
export type FeedbackRow = FunctionReturnType<
	typeof api.admin.productFeedback.list
>["page"][number];
/** The sender's email, or why there's none (`api.admin.productFeedback.contactEmail`). */
export type ContactEmail = FunctionReturnType<
	typeof api.admin.productFeedback.contactEmail
>;
export type FeedbackKind = AdminFeedback["kind"];
export type FeedbackStatus = AdminFeedback["status"];

export const FEEDBACK_KINDS = [
	"bug",
	"idea",
	"concern",
	"flag",
	"general",
] as const satisfies readonly FeedbackKind[];

export const FEEDBACK_STATUSES = [
	"new",
	"resolved",
] as const satisfies readonly FeedbackStatus[];

/** Problem, Idea, Concern, Flag, Other: shared with the feedback inbox's alert. */
export const KIND_LABEL = PRODUCT_FEEDBACK_KIND_LABELS;

export const KIND_VARIANT = {
	bug: "coral",
	concern: "ember",
	flag: "pink",
	general: "neutral",
	idea: "sky",
} as const satisfies Record<FeedbackKind, string>;

export const STATUS_LABEL = {
	new: "New",
	resolved: "Resolved",
} as const satisfies Record<FeedbackStatus, string>;

export const STATUS_VARIANT = {
	new: "lavender",
	resolved: "mint",
} as const satisfies Record<FeedbackStatus, string>;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long ago, roughly: "just now", "12 min", "5 h", "3 d". */
export function formatAge(at: number, now: number) {
	const ms = Math.max(0, now - at);
	if (ms < MINUTE) {
		return "just now";
	}
	if (ms < HOUR) {
		return `${Math.floor(ms / MINUTE)} min`;
	}
	if (ms < DAY) {
		return `${Math.floor(ms / HOUR)} h`;
	}
	return `${Math.floor(ms / DAY)} d`;
}
