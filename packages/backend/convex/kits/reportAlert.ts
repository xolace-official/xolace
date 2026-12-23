import { v } from "convex/values";
import { internalAction } from "../_generated/server";
import { KIT_REPORT, KIT_REPORT_REASONS } from "../lib/shared";
import {
	formatTime,
	sendStaffAlert,
	staffInbox,
} from "../outreach/email/staff";
import { reportReasonValidator, reportSurfaceValidator } from "./validators";

const HOUR_MS = 60 * 60 * 1000;
const SURFACES = {
	installed: "A kit they added",
	page: "The kit's page",
	shelf: "The shelf",
	web: "The web page",
} as const;

/**
 * Tells the team a kit was reported for something serious (#1247), so it's off
 * the shelf until someone looks. Never the kit's name or what the report says.
 */
export const send = internalAction({
	args: {
		caseId: v.id("kit_report_cases"),
		reason: reportReasonValidator,
		surface: reportSurfaceValidator,
	},
	handler: async (ctx, { caseId, reason, surface }) => {
		if (staffInbox()) {
			await sendStaffAlert(ctx, {
				idempotencyKey: `kit_report_case:${caseId}`,
				lead: [
					"A support kit is off the shelf until someone looks at a ",
					"serious report",
				],
				path: `/kits/reports/${caseId}`,
				rows: [
					["Reason", KIT_REPORT_REASONS[reason]],
					["From", SURFACES[surface]],
					["Raised", formatTime(Date.now())],
					["Decide within", `${KIT_REPORT.seriousDueMs / HOUR_MS} hours`],
				],
				screen: "Reports",
				subject: `Kit report: ${KIT_REPORT_REASONS[reason].toLowerCase()}`,
			});
		}
		return null;
	},
	returns: v.null(),
});
