import type { Doc } from "../_generated/dataModel";
import type { SentStatus } from "./validators";

// biome-ignore lint/performance/noBarrelFile: the letter limits and opening line moved to lib/shared and stay importable here under their old names (packages/backend/AGENTS.md, Public surface).
export {
	LETTER_MAX_CHARS,
	LETTER_MIN_CHARS,
	letterOpeningLine as openingLine,
} from "../lib/shared";

export const WAITING_MAX = 3;

export const SENT_LIST_MAX = 50;

export const SENT_LIST_READ_MAX = SENT_LIST_MAX * 4;

export const RECEIVED_LIST_MAX = 100;

export const MARK_SEEN_MAX = 50;

export const STRIKES_TO_PAUSE = 2;
export const STRIKE_WINDOW_DAYS = 90;
export const PAUSE_DAYS = 30;

export const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

export const METADATA_FRESH_DAYS = 14;
export const RECIPIENT_REST_DAYS = 7;
export const HEAVIER_FROM = 6;
export const AIM_WINDOW_HOURS = 72;
export const CANDIDATES_TRIED_MAX = 50;
export const FOLLOW_UP_PROBE_MAX = 20;
export const PLACE_BUDGET_RESERVE = { documentsRead: 2000, queries: 200 };
export const REFRESH_BUDGET = { documentsRead: 100, queries: 20 };
export const PLACE_AFTER_MS = 2 * 60 * 1000;
export const FOLLOW_UP_LOOK_AGAIN_MS = HOUR_MS;
export const RECIPIENT_PUSH_DELAY_MS = {
	max: 2 * HOUR_MS,
	min: 15 * MINUTE_MS,
} as const;

export function recipientPushDelay(random = Math.random()): number {
	const { max, min } = RECIPIENT_PUSH_DELAY_MS;
	return Math.round(min + random * (max - min));
}
export const LETTER_WAIT_DAYS = 30;
export const INVITE_BACKLOG_DAYS = 7;
export const SWEEP_EVERY_HOURS = 1;
export const SWEEP_BATCH = 50;
export const INVITE_COUNT_MAX = 1000;
export const RECHECK_DELAYS_MS = [
	5 * MINUTE_MS,
	30 * MINUTE_MS,
	2 * HOUR_MS,
] as const;

export const AIM_WINDOW_MS = AIM_WINDOW_HOURS * HOUR_MS;

export const REVIEW_KEEP_DAYS = 30;
export const REVIEW_OPEN_MAX_DAYS = 180;
export const LETTER_VIEW_AUDIT_KEEP_DAYS = 365;
export const STRIKE_KEEP_DAYS = STRIKE_WINDOW_DAYS + PAUSE_DAYS;
export const ERASE_BATCH = 50;
export const RETENTION_EVERY_HOURS = 24;

export const RECHECK_OVERDUE_MS = 10 * MINUTE_MS;
export const RECHECK_SWEEP_MAX = 25;

export function sentStatusOf(letter: Doc<"letters">): SentStatus | null {
	switch (letter.status) {
		case "unchecked":
		case "waiting":
			return "waiting";
		case "received":
			return letter.acknowledgedAt === undefined ? "received" : "acknowledged";
		case "returned":
			return "returned";
		case "held":
			return letter.heldLate ? "held" : null;
		default:
			return null;
	}
}

export function sentSeen(letter: Doc<"letters">): boolean {
	const status = sentStatusOf(letter);
	return status === "waiting" || letter.senderSeen === status;
}

export function holdsWaitingSlot(status: Doc<"letters">["status"]): boolean {
	return status === "waiting" || status === "unchecked";
}

export async function textHashOf(text: string): Promise<string> {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(text.trim())
	);
	return Array.from(new Uint8Array(digest), (b) =>
		b.toString(16).padStart(2, "0")
	).join("");
}
