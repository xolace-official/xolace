"use server";

import { headers } from "next/headers";

import { fieldsIn, type ReportState, reportFrom } from "./report-model";
import { sendReport } from "./send-report";

/** The report form's submit (#1247): works with no JavaScript too. */
export async function reportKit(
	shareId: string,
	_before: ReportState,
	form: FormData
): Promise<ReportState> {
	const fields = fieldsIn(form);
	const report = reportFrom(fields);
	if ("why" in report) {
		return { fields, status: "failed", why: report.why };
	}
	// Vercel writes this header itself, so a visitor can't pass off another address.
	const forwarded = (await headers()).get("x-forwarded-for") ?? "";
	const [visitorIp = ""] = forwarded.split(",");
	const why = await sendReport(String(shareId), report.body, visitorIp.trim());
	return why ? { fields, status: "failed", why } : { status: "sent" };
}
