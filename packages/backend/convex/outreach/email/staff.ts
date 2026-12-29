import type { ActionCtx } from "../../_generated/server";
import {
	allowlisted,
	emailConfigured,
	emailSender,
	emailTestMode,
	TEST_MODE_RECIPIENT,
} from "./config";
import { resendClient } from "./resend";

/**
 * Email to the team's own inbox, `ESCALATION_ALERT_TO`, about something that
 * can't wait for someone to open admin: an escalation event, a serious report of a
 * kit, or a chat report due within a day. It says what kind of thing it is and links to it, never whose it is
 * or what they wrote.
 */

const TRAILING_SLASHES = /\/+$/;

export interface StaffAlert {
	idempotencyKey: string;
	/** The first line, and what's bold in it. */
	lead: [before: string, bold: string];
	/** Where in admin. */
	path: string;
	rows: [name: string, value: string][];
	/** The screen's name, for when admin's address isn't set. */
	screen: string;
	subject: string;
}

/** The inbox, when mail can go to it; none sends nothing. */
export function staffInbox(): string | null {
	const inbox = process.env.ESCALATION_ALERT_TO?.trim();
	return inbox && emailConfigured() && allowlisted(inbox) ? inbox : null;
}

export const formatTime = (ms: number) =>
	`${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

const escapeHtml = (value: string) =>
	value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");

export async function sendStaffAlert(
	ctx: ActionCtx,
	{ idempotencyKey, lead, path, rows, screen, subject }: StaffAlert
): Promise<void> {
	const inbox = staffInbox();
	if (!inbox) {
		return;
	}
	const base = process.env.ADMIN_APP_URL?.trim().replace(TRAILING_SLASHES, "");
	const link = base ? `${base}${path}` : null;
	const open = link
		? `Review it in admin: ${link}`
		: `Review it in admin, under ${screen}.`;
	const table = rows
		.map(
			([name, value]) =>
				`<tr><td style="padding:2px 12px 2px 0;color:#666">${name}</td><td>${escapeHtml(value)}</td></tr>`
		)
		.join("");
	const action = link
		? `<p><a href="${escapeHtml(link)}">Review it in admin</a><br>${escapeHtml(link)}</p>`
		: `<p>${open}</p>`;
	const [before, bold] = lead;
	await resendClient().sendEmail(ctx, {
		...emailSender(),
		html: `<p>${before}<strong>${bold}</strong>.</p><table>${table}</table>${action}`,
		idempotencyKey,
		subject,
		text: [
			`${before}${bold}.`,
			"",
			...rows.map(([name, value]) => `${name}: ${value}`),
			"",
			open,
		].join("\n"),
		to: emailTestMode() ? TEST_MODE_RECIPIENT : inbox,
	});
}
