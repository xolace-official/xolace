/**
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

export async function scheduleFeedbackAlert(
	ctx: MutationCtx,
	feedbackId: Id<"product_feedback">
): Promise<void> {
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

const formatTime = (ms: number) =>
	`${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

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
