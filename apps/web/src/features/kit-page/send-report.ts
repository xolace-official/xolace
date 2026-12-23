import { z } from "zod";

import { ENV } from "@/env";
import { siteUrl } from "./convex-site";
import type { ReportBody, ReportFailure } from "./report-model";

const answerSchema = z.discriminatedUnion("ok", [
	z.object({ ok: z.literal(true) }),
	z.object({
		code: z.enum(["closed", "invalid", "too_many"]).catch("invalid"),
		ok: z.literal(false),
	}),
]);

/**
 * Passes a report on to Convex; null once it's in. Server-side only: the secret
 * proves it came from here, and `visitorIp` (hashed there, never kept) limits one
 * visitor. The log says nothing of the kit or what was sent.
 */
export async function sendReport(
	shareId: string,
	body: ReportBody,
	visitorIp: string
): Promise<ReportFailure | null> {
	try {
		const response = await fetch(`${siteUrl()}/kits/report`, {
			body: JSON.stringify({ ...body, id: shareId }),
			cache: "no-store",
			headers: {
				Authorization: `Bearer ${ENV.KIT_REPORT_SECRET ?? ""}`,
				"Content-Type": "application/json",
				"X-Visitor-Ip": visitorIp,
			},
			method: "POST",
		});
		const answer = answerSchema.safeParse(
			await response.json().catch(() => null)
		);
		if (!answer.success) {
			console.error(`The kit report endpoint answered ${response.status}`);
			return "unsent";
		}
		return answer.data.ok ? null : answer.data.code;
	} catch {
		console.error("The kit report endpoint didn't answer");
		return "unsent";
	}
}
