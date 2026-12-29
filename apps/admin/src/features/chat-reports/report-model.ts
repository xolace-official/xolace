import type { api } from "@xolace/backend/api";
import {
	CHAT_CHECK_REASON_LABELS,
	CHAT_REPORT_COPY_DAYS,
	CHAT_REPORT_REASON_LABELS,
} from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";

export type ReportRow = FunctionReturnType<
	typeof api.admin.chatReports.listQueue
>["page"][number];
export type Report = NonNullable<
	FunctionReturnType<typeof api.admin.chatReports.get>
>;
export type Evidence = FunctionReturnType<
	typeof api.admin.chatReports.openReport
>;
export type Copy = Evidence["copies"][number];
export type Message = Copy["items"][number];
export type Person = ReportRow["about"];
type Reasoned = Pick<ReportRow, "reason" | "source">;

/** A person and the check have reasons of the same name, each with its own words. */
export function reasonLabel({ reason, source }: Reasoned): string {
	const labels: Partial<Record<Reasoned["reason"], string>> =
		source === "member" ? CHAT_REPORT_REASON_LABELS : CHAT_CHECK_REASON_LABELS;
	return labels[reason] ?? reason;
}

export const SOURCE_LABEL = {
	classifier: "The safety check",
	member: "Someone in the chat",
} as const satisfies Record<ReportRow["source"], string>;

export const ROLE_LABEL = {
	/** Of a kind of chat there is none of yet. */
	participant: "Participant",
	seeker: "Seeker",
	xolacer: "Xolacer",
} as const satisfies Record<NonNullable<Person["role"]>, string>;

export const OUTCOME_LABEL = {
	ban: "Banned",
	dismiss: "Dismissed",
	hide: "Upheld",
	restrict: "Restricted",
	uphold: "Upheld",
	warn: "Warned",
} as const satisfies Record<NonNullable<ReportRow["action"]>, string>;

const COPY_KEPT_MS = CHAT_REPORT_COPY_DAYS * 24 * 60 * 60 * 1000;

/** Why a report has no copy: they go 30 days after closing, and some never had one. */
export const wasCopyDeleted = (
	{ resolvedAt }: Pick<ReportRow, "resolvedAt">,
	now: number
) => resolvedAt !== undefined && resolvedAt + COPY_KEPT_MS <= now;
