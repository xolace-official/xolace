import {
	ACUTE_NUDGE_BODY,
	fallbackFollowUpCard,
} from "../../ai/prompts/followUpCardWriter";
import type { CrisisContacts } from "../../lib/crisisResources";
import type { FollowUpTier } from "../validators";
import { DAILY_REPLY_CAP } from "./caps";

export const STRANGER_REPLY =
	"Hi. This bot works with the Xolace app. To get check-ins here, open Xolace → Settings → Reach me on… and link Telegram.\n\nIf you're in danger right now, call your local emergency number.";

export const EXPIRED_LINK_REPLY =
	"This link has expired. Open Xolace → Reach me on… for a new one.";

export const WELCOME =
	"You're linked 👋\nThis is where Xolace will check in on you: a short message with a few buttons. Tap an answer, or just write back.\n\nTelegram shows previews on your lock screen, so the first line of every message stays general.\n\nTo stop, send /stop or unlink in Xolace → Reach me on…";

export const GOODBYE_APP =
	"Unlinked. You won't get check-ins here. You can link again in Xolace anytime.";

export const STOP_REPLY =
	"Stopped. This chat is no longer linked, and you won't get check-ins here.\nTo link again, open Xolace → Reach me on…";

export const HELP =
	"I'm Xolace's check-in bot. When Xolace checks in, it happens here: tap an answer or write back.\n/stop unlinks this chat.";

export const RELINKED =
	"This chat now gets check-ins for the Xolace account you just linked.";

export const OLD_CHAT = "No longer linked to Xolace.";

export const ACCOUNT_DELETED =
	"Your Xolace account was deleted and this chat is no longer linked. Telegram keeps earlier messages here; delete the chat to remove them.";

export const REVOKED_REPLY =
	"This chat isn't linked to Xolace anymore. To link it again, open Xolace → Reach me on… for a fresh link.\n\nIf you're in danger right now, call your local emergency number.";

export const MEDIA_ONLY_REPLY =
	"I can only read text here, so I couldn't take that in. Write it to me in words and I'll answer.\n\nIf you're in danger right now, call your local emergency number.";

export const LINKED_COMMANDS = [
	{ command: "stop", description: "Unlink this chat from Xolace" },
	{ command: "help", description: "What this bot does" },
] as const;

export const BOT_PROFILE = {
	commands: [{ command: "help", description: "What this bot does" }],
	description:
		"Xolace's check-in bot. Link it from the Xolace app (Settings → Reach me on…) and check-ins arrive here: tap an answer or write back.\n\nIf you're in danger right now, call your local emergency number.",
	name: "Xolace",
	shortDescription: "Check-ins from the Xolace app.",
} as const;

export function nudgeFirstLine(tier: FollowUpTier): string {
	return tier === "acute" ? ACUTE_NUDGE_BODY : fallbackFollowUpCard(tier);
}

export const ANSWER_BUTTONS = {
	heavier: "🌧 Heavier",
	lighter: "🌤 Lighter",
	still_here: "☁️ Still with it",
} as const;

export const REVEAL_BUTTON = "What was this about?";

export const SUPPORT_RESOURCES_BUTTON = "Support resources";

export const OPEN_XOLACE_BUTTON = "Open Xolace";

export const DECLINE_MOMENT_BUTTON = "Don't check in about this";

export const MOMENT_DECLINED = "Okay, I won't check in about that again.";

export const CHECKED_IN = {
	heavier: "✓ Checked in: heavier",
	lighter: "✓ Checked in: lighter",
	still_here: "✓ Checked in: still sitting with it",
} as const;

export const CHECKED_IN_ANCHORED = "✓ Checked in";

export const CHECK_IN_CLOSED = "This check-in is closed. Nothing to do here.";

export const CHECK_IN_CLOSED_TOAST = "This check-in has closed";

export const ALREADY_ANSWERED_TOAST = "Already answered";

export const REPLY_FAILED =
	"I couldn't reply just now — I'm still here in Xolace.";

export function crisisReply(contacts: CrisisContacts | null): string {
	const help = contacts
		? [
				`If you're in danger right now, call ${contacts.emergencyNumber}.`,
				...contacts.helplines.map((h) => `${h.label}: ${h.value}`),
			]
		: ["If you're in danger right now, call your local emergency number."];
	return [
		"I'm really glad you told me.",
		help.join("\n"),
		"I'm still here, and so is Xolace.",
	].join("\n\n");
}

export const MORE_SUPPORT_BUTTON = "More support options";

export const FIND_A_HELPLINE_BUTTON = "Find a helpline";

export const NEXT_STEP_BUTTON = "Something that might help";

export const CAP_REPLY =
	"I've hit my reply limit for today. You can keep going in Xolace, and I'll be back here tomorrow.";

export const CAP_UPSELL = `That's my ${DAILY_REPLY_CAP.free} replies for today on the free plan. With Xolace+ I can keep talking with you here, up to ${DAILY_REPLY_CAP.plus} a day. Or carry on in Xolace now, and I'll be back here tomorrow.`;

export const GET_PLUS_BUTTON = "Get Xolace+";
