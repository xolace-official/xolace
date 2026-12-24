import { v } from "convex/values";
import { internal } from "../_generated/api";
import { httpAction, internalMutation } from "../_generated/server";
import { rateLimiter } from "../lib/rateLimits";
import { KIT_REPORT, KIT_REPORT_REASONS } from "../lib/shared";
import { json, webCaller } from "../lib/webCaller";
import {
	type ReportRefusal,
	refused,
	reportedByLink,
	reportResultValidator,
} from "./report";
import { fileReport } from "./reportCases";
import { kitsEnabled } from "./switch";
import { type ReportReason, reportReasonValidator } from "./validators";

/** Reporting a kit from its public web page, by anyone (#1247). */

export const KIT_REPORT_PATH = "/kits/report";

const HTTP_STATUS = {
	closed: 404,
	invalid: 400,
	too_many: 429,
} as const satisfies Record<ReportRefusal["code"], number>;

const reportFields = {
	/** To answer them; gone once the report is decided. */
	email: v.optional(v.string()),
	/** Gone with the email. */
	note: v.optional(v.string()),
	reason: reportReasonValidator,
	shareId: v.string(),
	spam: v.optional(v.literal(true)),
};

/** Refusals are returned, not thrown, so the count isn't rolled back. */
export const send = internalMutation({
	args: { ...reportFields, visitor: v.string() },
	handler: async (ctx, { shareId, visitor, ...report }) => {
		if (
			!(
				(await rateLimiter.limit(ctx, "kitReportVisitor", { key: visitor }))
					.ok && (await rateLimiter.limit(ctx, "kitReportWeb")).ok
			)
		) {
			return refused("too_many");
		}
		const found = kitsEnabled() ? await reportedByLink(ctx, shareId) : null;
		if (!found) {
			return refused("closed");
		}
		await fileReport(ctx, found.kit, {
			...report,
			surface: "web",
			versionId: found.versionId,
		});
		return { ok: true as const };
	},
	returns: reportResultValidator,
});

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

const isReason = (value: unknown): value is ReportReason =>
	typeof value === "string" && Object.hasOwn(KIT_REPORT_REASONS, value);

/** A line they may leave empty: absent, trimmed, or null when it isn't one. */
function optionalText(value: unknown, maxChars: number) {
	if (value === undefined) {
		return;
	}
	const text = typeof value === "string" ? value.trim() : null;
	if (text === null || text.length > maxChars) {
		return null;
	}
	return text || undefined;
}

/** The report in a request's body; null for anything else. */
async function reportIn(request: Request) {
	let body: Record<string, unknown>;
	try {
		body = { ...(await request.json()) };
	} catch {
		return null;
	}
	const { id, reason, spam } = body;
	const email = optionalText(body.email, KIT_REPORT.emailMaxChars);
	const note = optionalText(body.note, KIT_REPORT.noteMaxChars);
	if (
		typeof id !== "string" ||
		!isReason(reason) ||
		note === null ||
		email === null ||
		(email !== undefined && !EMAIL.test(email)) ||
		(spam !== undefined && !(spam === true && reason === "something_else"))
	) {
		return null;
	}
	return {
		...(email ? { email } : {}),
		...(note ? { note } : {}),
		reason,
		shareId: id,
		...(spam ? { spam: true as const } : {}),
	};
}

/**
 * `POST /kits/report` with `{ id, reason, spam?, note?, email? }`, `id` the one in
 * the kit's link, from the website's server with `Authorization: Bearer
 * <KIT_REPORT_SECRET>` and the visitor's address in `X-Visitor-Ip`. Always
 * `{ ok: true }` or `{ ok: false, code }`: 404 `closed`, 400 `invalid`, 429
 * `too_many`. A bare 401 without the secret, counting nothing.
 */
export const kitWebReport = httpAction(async (ctx, request) => {
	const caller = await webCaller(request, process.env.KIT_REPORT_SECRET);
	if (!caller.ok) {
		return caller.refusal;
	}
	const report = await reportIn(request);
	const result = report
		? await ctx.runMutation(internal.kits.webReport.send, {
				...report,
				visitor: caller.visitor,
			})
		: refused("invalid");
	return json(result, result.ok ? 200 : HTTP_STATUS[result.code]);
});
