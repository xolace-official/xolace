const DEFAULT_FROM = "Xolace <hello@notifications.xolaceinc.com>";

/** Where every test-mode email goes: Resend's own sink, never a person. */
export const TEST_MODE_RECIPIENT = "delivered@resend.dev";

export function emailConfigured(): boolean {
	return Boolean(process.env.RESEND_API_KEY);
}

export function emailTestMode(): boolean {
	return process.env.EMAIL_TEST_MODE?.trim().toLowerCase() !== "false";
}

export function emailSender(): { from: string; replyTo: string[] } {
	const replyTo = process.env.EMAIL_REPLY_TO?.trim();
	return {
		from: process.env.EMAIL_FROM?.trim() || DEFAULT_FROM,
		replyTo: replyTo ? [replyTo] : [],
	};
}

export function allowlisted(address: string): boolean {
	const list = process.env.EMAIL_ALLOWLIST?.split(",")
		.map((entry) => entry.trim().toLowerCase())
		.filter(Boolean);
	return !list?.length || list.includes(address.trim().toLowerCase());
}
