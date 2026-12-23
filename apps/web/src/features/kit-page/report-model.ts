import {
	KIT_REPORT,
	KIT_REPORT_REASONS,
	type KitReportReason,
} from "@xolace/backend/shared";
import { z } from "zod";

import type { KIT_WEB } from "./copy";

/** What the form offers: every reason, and spam, which is stored as something else. */
export type WebReason = KitReportReason | "spam";
/** In the form's order, what could hurt someone first. */
export const WEB_REASONS = [
	"self_harm",
	"eating_disorders",
	"dangerous_advice",
	"child_safety",
	"medical_claims",
	"private_info",
	"harassment",
	"spam",
	"something_else",
] as const satisfies readonly WebReason[];

export type ReportFailure = keyof typeof KIT_WEB.report.failed;

/** What they filled in, given back so a report that didn't go in isn't typed again. */
export interface ReportFields {
	email: string;
	note: string;
	reason: string;
}

export type ReportState =
	| { status: "asking" }
	| { status: "sent" }
	| { fields: ReportFields; status: "failed"; why: ReportFailure };

export function fieldsIn(form: FormData): ReportFields {
	const text = (name: keyof ReportFields) => {
		const value = form.get(name);
		return typeof value === "string" ? value.trim() : "";
	};
	return { email: text("email"), note: text("note"), reason: text("reason") };
}

const isReason = (reason: string): reason is KitReportReason =>
	Object.hasOwn(KIT_REPORT_REASONS, reason);

const EMAIL = z.email().max(KIT_REPORT.emailMaxChars);

/** What `POST /kits/report` takes besides the kit's id (`convex/kits/webReport.ts`). */
export interface ReportBody {
	email?: string;
	note?: string;
	reason: KitReportReason;
	spam?: true;
}

/** The report to send, or what to fix first. */
export function reportFrom({
	email,
	note,
	reason,
}: ReportFields): { body: ReportBody } | { why: ReportFailure } {
	const spam = reason === "spam";
	if (!(spam || isReason(reason))) {
		return { why: "invalid" };
	}
	if (email && !EMAIL.safeParse(email).success) {
		return { why: "email" };
	}
	return {
		body: {
			...(spam ? { reason: "something_else", spam: true } : { reason }),
			...(note ? { note: note.slice(0, KIT_REPORT.noteMaxChars) } : {}),
			...(email ? { email } : {}),
		},
	};
}
