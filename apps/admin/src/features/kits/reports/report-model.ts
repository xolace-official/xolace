import type { api } from "@xolace/backend/api";
import { KIT_REPORT_REASONS } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";
import type { AttentionItem } from "@/features/overview/attention";

/** What Reports shows, as `admin.kitReports` sends it (#1247). */
export type CaseRow = FunctionReturnType<
	typeof api.admin.kitReports.listCases
>[number];
export type OpenCase = NonNullable<
	FunctionReturnType<typeof api.admin.kitReports.openCase>
>;
export type Report = OpenCase["list"][number];

export const CASE_LABEL = {
	dismissed: "Dismissed",
	open: "Open",
	upheld: "Upheld",
} as const satisfies Record<OpenCase["state"], string>;

export const CASE_VARIANT = {
	dismissed: "neutral",
	open: "lavender",
	upheld: "coral",
} as const satisfies Record<OpenCase["state"], string>;

export const SURFACE_LABEL = {
	installed: "From a copy they added",
	page: "From its page in the app",
	shelf: "From the shelf",
	web: "From the web page",
} as const satisfies Record<Report["surface"], string>;

/** "Something else: selling something or spam". */
export const reasonLabel = ({
	reason,
	spam,
}: Pick<Report, "reason" | "spam">) =>
	spam ? "Selling something or spam" : KIT_REPORT_REASONS[reason];

/** How many people, never who: a web report has nobody signed in to count twice. */
export const reportedBy = (n: number) =>
	`Reported ${n === 1 ? "once" : `${n} times`}`;

/** Overview's count: only a serious report is emailed. */
export function reportsAttention(
	cases: readonly Pick<CaseRow, "serious">[]
): AttentionItem[] {
	if (cases.length === 0) {
		return [];
	}
	const serious = cases.filter((row) => row.serious).length;
	return [
		{
			href: "/kits/reports",
			id: "kits-reported",
			kind: "kits",
			reason: serious === 0 ? "None serious" : `${serious} serious`,
			title: `${cases.length} ${cases.length === 1 ? "kit was" : "kits were"} reported`,
		},
	];
}
