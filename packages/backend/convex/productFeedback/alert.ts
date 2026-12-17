/**
 * The feedback inbox's alert (#1066, spec #1065): one short email per
 * problem, idea or concern, so the team knows to look in admin. It holds
 * the kind, the screen, the platform, the app version, update and build,
 * the time, and a link to the item in admin. Never the user's words, name
 * or address: those stay in Xolace, behind the admin role.
 *
 * - Flags send nothing: Stream's moderation queue already has them.
 * - `FEEDBACK_ALERT_TO` names the inbox; unset (dev, preview), nothing is
 *   sent. Nor is anything without `RESEND_API_KEY`.
 * - The link is built from `ADMIN_APP_URL`; unset, the email says where to
 *   look instead.
 * - `EMAIL_TEST_MODE` applies as it does to outreach: in test mode the
 *   alert goes to Resend's test address. So does `EMAIL_ALLOWLIST`
 *   (staging): an inbox off it gets nothing.
 * - Scheduled from the submit, so it runs after the feedback is committed
 *   and a failed send never fails the submit.
 *
 * Sent through the Resend component directly (`resendClient`), not
 * outreach's `queueEmail`: an alert is no outreach delivery. The client
 * names outreach's event callback, which the component keeps from the
 * latest send, and that callback ignores an email no delivery holds.
 */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalAction,
	internalQuery,
	type MutationCtx,
} from "../_generated/server";
import { PRODUCT_FEEDBACK_KIND_LABELS } from "../lib/shared";
import {
	allowlisted,
	emailConfigured,
	emailSender,
	emailTestMode,
	TEST_MODE_RECIPIENT,
} from "../outreach/email/config";
import { resendClient } from "../outreach/email/resend";

const TRAILING_SLASHES = /\/+$/;

type Kind = Doc<"product_feedback">["kind"];
type AlertKind = Exclude<Kind, "flag">;

const isAlertKind = (kind: Kind): kind is AlertKind => kind !== "flag";

/** Call from the mutation that saved the feedback, after the insert. */
export async function scheduleFeedbackAlert(
	ctx: MutationCtx,
	feedbackId: Id<"product_feedback">
): Promise<void> {
	// No inbox (dev, preview, e2e): don't schedule a job that would send nothing.
	if (!process.env.FEEDBACK_ALERT_TO) {
		return;
	}
	await ctx.scheduler.runAfter(0, internal.productFeedback.alert.send, {
		feedbackId,
	});
}

const factsValidator = v.object({
	context: v.object({
		appVersion: v.string(),
		buildNumber: v.optional(v.string()),
		channel: v.optional(v.string()),
		platform: v.string(),
		route: v.string(),
		updateId: v.optional(v.string()),
	}),
	createdAt: v.number(),
	kind: v.union(
		v.literal("bug"),
		v.literal("idea"),
		v.literal("concern"),
		v.literal("flag"),
		v.literal("general")
	),
});

type Facts = typeof factsValidator.type;

/**
 * What the alert may say about an item: no text, no sender, no subject.
 * The returns validator is the allow-list.
 */
export const facts = internalQuery({
	args: { feedbackId: v.id("product_feedback") },
	handler: async (ctx, { feedbackId }) => {
		const row = await ctx.db.get("product_feedback", feedbackId);
		if (!row) {
			return null;
		}
		const { appVersion, buildNumber, channel, platform, route, updateId } =
			row.context;
		return {
			context: {
				appVersion,
				...(buildNumber !== undefined && { buildNumber }),
				...(channel !== undefined && { channel }),
				platform,
				route,
				...(updateId !== undefined && { updateId }),
			},
			createdAt: row.createdAt,
			kind: row.kind,
		};
	},
	returns: v.union(v.null(), factsValidator),
});

/** Emails the inbox about one item, when the deployment names an inbox. */
export const send = internalAction({
	args: { feedbackId: v.id("product_feedback") },
	handler: async (ctx, { feedbackId }) => {
		const inbox = process.env.FEEDBACK_ALERT_TO?.trim();
		if (!(inbox && emailConfigured() && allowlisted(inbox))) {
			return null;
		}
		const item = await ctx.runQuery(internal.productFeedback.alert.facts, {
			feedbackId,
		});
		if (!(item && isAlertKind(item.kind))) {
			return null;
		}
		const email = renderAlert(feedbackId, { ...item, kind: item.kind });
		await resendClient().sendEmail(ctx, {
			...emailSender(),
			...email,
			idempotencyKey: `product_feedback:${feedbackId}`,
			to: emailTestMode() ? TEST_MODE_RECIPIENT : inbox,
		});
		return null;
	},
	returns: v.null(),
});

/** "2026-12-10 12:30 UTC": the inbox reads one zone. */
const formatTime = (ms: number) =>
	`${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** The item's page in admin, or null when `ADMIN_APP_URL` is unset. */
function adminLink(feedbackId: Id<"product_feedback">): string | null {
	const base = process.env.ADMIN_APP_URL?.trim().replace(TRAILING_SLASHES, "");
	return base ? `${base}/feedback/${feedbackId}` : null;
}

const escapeHtml = (value: string) =>
	value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");

function renderAlert(
	feedbackId: Id<"product_feedback">,
	item: Facts & { kind: AlertKind }
): { html: string; subject: string; text: string } {
	const label = PRODUCT_FEEDBACK_KIND_LABELS[item.kind];
	const { appVersion, buildNumber, channel, platform, route, updateId } =
		item.context;
	const rows: [string, string][] = [
		["Kind", label],
		["Screen", route],
		["Platform", platform],
		["Version", appVersion],
		["Update", updateId ?? "—"],
		["Build", buildNumber ?? "—"],
		["Channel", channel ?? "—"],
		["Sent", formatTime(item.createdAt)],
	];
	const link = adminLink(feedbackId);
	const open = link
		? `Read it in admin: ${link}`
		: "Read it in admin, under Feedback.";
	const text = [
		`New product feedback: ${label}.`,
		"",
		...rows.map(([name, value]) => `${name}: ${value}`),
		"",
		open,
	].join("\n");
	const table = rows
		.map(
			([name, value]) =>
				`<tr><td style="padding:2px 12px 2px 0;color:#666">${name}</td><td>${escapeHtml(value)}</td></tr>`
		)
		.join("");
	const action = link
		? `<p><a href="${escapeHtml(link)}">Read it in admin</a><br>${escapeHtml(link)}</p>`
		: "<p>Read it in admin, under Feedback.</p>";
	const html = `<p>New product feedback: <strong>${label}</strong>.</p><table>${table}</table>${action}`;
	return {
		html,
		subject: `${label}: ${route} on ${platform} ${appVersion}`,
		text,
	};
}
