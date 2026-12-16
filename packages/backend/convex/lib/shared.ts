export const ERROR_CODES = {
	/** A gift someone already claimed (#1025). */
	giftAlreadyClaimed: "gift_already_claimed",
	/** A gift staff cancelled or its giver was refunded for (#1025, #1030, #1034). */
	giftCancelled: "gift_cancelled",
	/** No gift has this code, or what was typed can't be one (#1025). */
	giftCodeUnknown: "gift_code_unknown",
	/** The caller gave this gift: a gift is for someone else (#1025). */
	giftOwn: "gift_own",
	/**
	 * A Plus month for someone who has Plus, or a gifted month running
	 * (#1028's stopgap). No longer sent: since #1029 the month waits
	 * instead. Kept so the code stays reserved and never means anything else.
	 */
	giftPlusActive: "gift_plus_active",
	/** A gift's name or note over its limit (#1026). */
	giftSignatureTooLong: "gift_signature_too_long",
	invalidPieceTitle: "invalid_piece_title",
	/**
	 * A correction naming something on their Never learn list (#1080, #1081):
	 * Xolace keeps none of it until they clear the entry.
	 */
	memoryCorrectionNeverLearn: "memory_correction_never_learn",
	/**
	 * A correction memory can't keep (#1080): empty, a feeling, or holding a
	 * number or address it never keeps.
	 */
	memoryCorrectionRefused: "memory_correction_refused",
	/** A memory item that is gone, forgotten or not theirs (#1080). */
	memoryItemGone: "memory_item_gone",
	/** A topic to forget that names nothing, or is too long (#1081). */
	memoryTopicRefused: "memory_topic_refused",
	rateLimited: "rate_limited",
	reflectionRateLimited: "reflection_rate_limited",
	safeguardRejected: "content_policy_violation",
	swapLimitReached: "swap_limit_reached",
	swapNotAllowed: "swap_not_allowed",
} as const;
export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];
export type SessionErrorCode =
	| typeof ERROR_CODES.safeguardRejected
	| typeof ERROR_CODES.reflectionRateLimited;

export const STREAK_MILESTONES = [7, 30, 100] as const;
export const STREAK_MILESTONE_EVERY = 100;

export function isStreakMilestone(streak: number): boolean {
	const last = STREAK_MILESTONES[STREAK_MILESTONES.length - 1];
	return (
		(STREAK_MILESTONES as readonly number[]).includes(streak) ||
		(streak > last && streak % STREAK_MILESTONE_EVERY === 0)
	);
}

export const BADGE_PIN_LIMIT = 3;
export const LIBRARY_HELPED_FLOOR = 15;

export const QUOTE_REPLY_MAX_CHARS = 500;
/** The longest correction to a memory item kept: one sentence, as an item is (#1080). */
export const MEMORY_CORRECTION_MAX_CHARS = 280;

/** The longest topic a user may ask Xolace to forget (#1081). */
export const MEMORY_TOPIC_MAX_CHARS = 120;

/** The most users one memory backfill plan may name (#1086). Admin only. */
export const MEMORY_BACKFILL_MAX_NAMED_USERS = 500;

export const REFLECTION_INPUT_MAX_CHARS = 5000;
/** Feeling words a reflection may carry alongside (or instead of) its text (B10). */
export const REFLECTION_MAX_TEXTURES = 4;
export const REFINEMENT_MAX_TURNS = 2;
export const EXERCISE_MAX_SWAPS = 2;

const SPOKEN_CHARACTER = /[\p{L}\p{N}]/u;
export const hasSpokenContent = (text: string): boolean =>
	SPOKEN_CHARACTER.test(text);

export const VOICE_SLUGS = ["sage", "wren", "vesper", "ash"] as const;
export type VoiceSlug = (typeof VOICE_SLUGS)[number];
export const isVoiceSlug = (slug: string | undefined): slug is VoiceSlug =>
	(VOICE_SLUGS as readonly (string | undefined)[]).includes(slug);
export const TALK_FALLBACK_VOICE: VoiceSlug = "vesper";
export const COMPANION_FALLBACK_NAME = "Ember";

export const TALK_DEMO_LINE_MAX_CHARS = 1000;
/**
 * Fewer credits than this (1 credit = 1 talk second) and a talk or "Say
 * more" can't start (#967): the server throws `talk_time_used`, the app
 * offers "More talk time" instead. A shipped build keeps its value, so it
 * may only move down: a build holding a higher one hides talk a little early.
 */
export const TALK_MIN_TO_START = 120;
/**
 * 1 credit = 1 talk second (ADR 0006): what a client divides by to show
 * credits as talk minutes. Server code reads it from `credits/config.ts`.
 */
export const TALK_CREDITS_PER_MINUTE = 60;
/**
 * The credit pack catalogue (#968): store product id → the credits its pack
 * grants. The server grants only these, and the app offers only these, so a
 * product in the store's `credits` offering but not here is never sold. A
 * shipped build keeps its copy: add packs freely, but take one out of the
 * store's offering before removing it here.
 */
export const CREDIT_PACKS: Readonly<Record<string, number>> = {
	xolace_credits_240: 240, // 4 talk minutes
	xolace_credits_1200: 1200, // 20 talk minutes
	xolace_credits_3600: 3600, // 60 talk minutes
};
/** What one gift product gives whoever claims it (#1022, ADR 0009). */
export type GiftProduct =
	| { kind: "credits"; credits: number }
	| { kind: "plus_month" };
/**
 * The gift catalogue (#1024): store product id → what its gift gives. Its
 * own products, never a pack's, so the pack grant can't credit a giver
 * (ADR 0009); each credit gift is priced like its pack. The server records
 * only these and the app sells only these. A shipped build keeps its copy:
 * add gifts freely, but take one out of the store's offering before
 * removing it here. The Plus month (#1028) is attached to no entitlement in
 * RevenueCat, so buying it never gives its giver Plus.
 */
export const GIFT_PRODUCTS: Readonly<Record<string, GiftProduct>> = {
	xolace_gift_credits_240: { credits: 240, kind: "credits" },
	xolace_gift_credits_1200: { credits: 1200, kind: "credits" },
	xolace_gift_credits_3600: { credits: 3600, kind: "credits" },
	xolace_gift_plus_month: { kind: "plus_month" },
};
/** A catalogue gift's product, or undefined for any other product (a pack's included). */
export const giftProductOf = (productId: string): GiftProduct | undefined =>
	Object.hasOwn(GIFT_PRODUCTS, productId)
		? GIFT_PRODUCTS[productId]
		: undefined;
/**
 * A gift code's characters (#1024): 8 digits and 23 letters, none mistaken
 * for another when read or typed (no 0/O, no 1/I/L). A shipped build keeps
 * its copy to check what's typed: never take a character out.
 */
export const GIFT_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
/** A gift code's length, and its groups for reading out: "K7QX-29PM". */
export const GIFT_CODE_LENGTH = 8;
export const GIFT_CODE_GROUP = 4;
/** Separators people type in a code, or a keyboard swaps in: spaces, dashes, dots. */
const GIFT_CODE_SEPARATORS = /[\s\-\u2010-\u2015.]/g;
const GIFT_CODE_SHAPE = new RegExp(
	`^[${GIFT_CODE_ALPHABET}]{${GIFT_CODE_LENGTH}}$`
);
/**
 * A gift code as typed, in its stored form ("k7qx 29pm" → "K7QX-29PM"), or
 * undefined when it can't be one. Case, spaces and the dash don't matter.
 * Look-alikes aren't mapped: no code holds 0, O, 1, I or L, so a code
 * typed with one is mistyped whichever was meant.
 */
export function normalizeGiftCode(typed: string): string | undefined {
	const bare = typed.replace(GIFT_CODE_SEPARATORS, "").toUpperCase();
	if (!GIFT_CODE_SHAPE.test(bare)) {
		return;
	}
	return `${bare.slice(0, GIFT_CODE_GROUP)}-${bare.slice(GIFT_CODE_GROUP)}`;
}
/**
 * The longest name and note a giver may sign a gift with (#1026), in UTF-16
 * units as a text field counts them, after trimming. The server refuses
 * longer. A shipped build keeps its copy: may only grow.
 */
export const GIFT_NAME_MAX_CHARS = 40;
export const GIFT_NOTE_MAX_CHARS = 200;
/** The name and note a giver signs a gift with (#1026); either may be absent. */
export type GiftSignature = { name?: string; note?: string };
/**
 * A gift's signature as typed, trimmed, with an empty name or note left
 * out; undefined when a part is longer than its limit.
 */
export function giftSignatureOf(
	typed: GiftSignature
): GiftSignature | undefined {
	const name = typed.name?.trim() ?? "";
	const note = typed.note?.trim() ?? "";
	if (name.length > GIFT_NAME_MAX_CHARS || note.length > GIFT_NOTE_MAX_CHARS) {
		return;
	}
	return { ...(name && { name }), ...(note && { note }) };
}
/** Whether a signature says anything: a name, a note or both. */
export const isSigned = (signature: GiftSignature): boolean =>
	Boolean(signature.name || signature.note);
/**
 * A piece's lengths, in seconds (#982): 30 s, 1, 2 and 3 min, nothing else.
 * The server refuses any other. A shipped build keeps its list: add a length
 * on the server before any build offers it.
 */
export const PIECE_LENGTHS_S = [30, 60, 120, 180] as const;
export type PieceLengthS = (typeof PIECE_LENGTHS_S)[number];
/**
 * What a piece costs (#982): 100 credits a minute, for free and Plus alike.
 * The app shows `piecePrice` before generate; the server computes it again
 * and refuses a generate whose shown price differs, so a build holding an
 * old price is told the new one, never charged it unseen.
 */
export const PIECE_CREDITS_PER_MINUTE = 100;
const SECONDS_PER_MINUTE = 60;
export const piecePrice = (lengthS: number): number =>
	Math.round((lengthS * PIECE_CREDITS_PER_MINUTE) / SECONDS_PER_MINUTE);
/** A piece's description, at its longest after trimming (#997). */
export const PIECE_DESCRIPTION_MAX_CHARS = 1000;
/**
 * A piece's lyrics, at their longest after trimming (#1000): room for a
 * 3-minute song's verses and choruses. May only grow: a shipped build
 * caps its field at the value it was built with.
 */
export const PIECE_LYRICS_MAX_CHARS = 3000;
/**
 * A piece's title as its maker renames it (#1007), at its longest after
 * trimming. May only grow: a shipped build caps its field at this value.
 */
export const PIECE_TITLE_MAX_CHARS = 60;
/**
 * The pushes telling a maker a piece is ready or didn't come through
 * (#1005), as their `data.type`: the app suppresses them in the foreground
 * and opens the thread on a tap. Only append: a shipped build knows the
 * ones it was built with, and sends any other tap home.
 */
export const PIECE_NOTICE_TYPES = ["piece_ready", "piece_failed"] as const;
export type PieceNoticeType = (typeof PIECE_NOTICE_TYPES)[number];
/**
 * A maker's section plan (#1001), within ElevenLabs' composition-plan
 * limits (30 chunks of 3–120 s, 30 lines of 200 characters each, styles in
 * English). Eight sections still fit a 30 s piece at 3 s each. Each may
 * only grow: a shipped build caps its sheet at the values it was built with.
 */
export const PIECE_SECTIONS_MAX = 8;
/** How long a section is next to the others: 1 (shortest) to 4. */
export const PIECE_SECTION_WEIGHT_MAX = 4;
export const PIECE_SECTION_NAME_MAX_CHARS = 40;
/** Styles for the whole piece, and for one section. */
export const PIECE_STYLES_MAX = 8;
export const PIECE_SECTION_STYLES_MAX = 5;
export const PIECE_STYLE_MAX_CHARS = 60;
/** One section's lines, and one line's length (ElevenLabs' own limit). */
export const PIECE_SECTION_LINES_MAX = 16;
export const PIECE_LINE_MAX_CHARS = 200;
/** ElevenLabs' bounds on one section of a plan, in ms. */
const SECTION_MIN_MS = 3000;
const SECTION_MAX_MS = 120_000;

const clampSection = (ms: number) =>
	Math.min(SECTION_MAX_MS, Math.max(SECTION_MIN_MS, ms));

/**
 * Section lengths in the given shares that add up to `targetMs` exactly,
 * each within ElevenLabs' 3–120 s; undefined when they can't. The server
 * fits a plan with it and the Sections sheet shows each section's time
 * with it, so the times shown are the times made, to within a few ms.
 */
export function fitSectionMs(
	shares: readonly number[],
	targetMs: number
): number[] | undefined {
	const sum = shares.reduce((a, b) => a + b, 0);
	if (shares.length === 0 || !(sum > 0)) {
		return;
	}
	const fitted = shares.map((s) =>
		clampSection(Math.floor((s * targetMs) / sum))
	);
	let left = targetMs - fitted.reduce((a, b) => a + b, 0);
	// From the last section back, each takes what it can of the difference.
	for (let i = fitted.length - 1; i >= 0 && left !== 0; i--) {
		const next = clampSection(fitted[i] + left);
		left -= next - fitted[i];
		fitted[i] = next;
	}
	return left === 0 ? fitted : undefined;
}
/**
 * How many chunks each section is made in (#1001): one, or more when its
 * share of `targetMs` is past ElevenLabs' 120 s, each with the part's name
 * and styles. So any plan the Sections sheet allows fills any length, one
 * part on a 3 min piece included.
 */
export function sectionSplits(
	shares: readonly number[],
	targetMs: number
): number[] {
	const sum = shares.reduce((a, b) => a + b, 0);
	return shares.map((s) =>
		sum > 0 ? Math.max(1, Math.ceil((s * targetMs) / sum / SECTION_MAX_MS)) : 1
	);
}

/**
 * Each section's whole time in `targetMs`, as it will be made in the chunks
 * `sectionSplits` gives it; undefined when they can't fit. What the
 * Sections sheet shows.
 */
export function sectionMs(
	shares: readonly number[],
	targetMs: number
): number[] | undefined {
	const splits = sectionSplits(shares, targetMs);
	const fitted = fitSectionMs(
		shares.flatMap((s, i) =>
			Array.from({ length: splits[i] }, () => s / splits[i])
		),
		targetMs
	);
	if (!fitted) {
		return;
	}
	let at = 0;
	return splits.map((n) => {
		const ms = fitted.slice(at, at + n).reduce((a, b) => a + b, 0);
		at += n;
		return ms;
	});
}

/**
 * The most one goodwill grant can give (#971): 60 talk minutes, the biggest
 * credit pack. More needs a second grant with its own reason. Admin only.
 */
export const GOODWILL_MAX_CREDITS = 3600;
/** A goodwill grant's reason, at its longest after trimming (#971). */
export const GOODWILL_REASON_MAX_CHARS = 500;
/**
 * The monthly music ceiling staff may set, in whole minutes (#1003): at
 * least 1 (it is never removed) and at most 50,000, ten times the biggest
 * ElevenLabs plan, so a typo can't take the ceiling off. Admin only.
 */
export const PIECE_CEILING_MINUTES_MAX = 50_000;
export const INTAKE_MAX_SELECTIONS = 3;
export const DISPLAY_NAME_MAX_CODE_POINTS = 30;

export const XOLACER_BIO_MAX_CHARS = 160;
export const XOLACER_NAME_MAX_CHARS = 40;
export const CRISIS_RESOURCES_KIND = "crisis_resources";

export const LETTER_MIN_CHARS = 40;
export const LETTER_MAX_CHARS = 500;
const LETTER_LINE_MAX_CHARS = 46;
const LETTER_LINE_CUT_CHARS = 44;
const TRAILING_PARTIAL_WORD = /\s+\S*$/;

export function letterOpeningLine(text: string): string {
	const first = text.split("\n")[0] ?? "";
	return first.length > LETTER_LINE_MAX_CHARS
		? `${first.slice(0, LETTER_LINE_CUT_CHARS).replace(TRAILING_PARTIAL_WORD, "")}…`
		: first;
}

export const RETENTION_KEEPS_LONGER = [
	"6_months",
	"1_year",
	"indefinite",
] as const;
export type RetentionTier = (typeof RETENTION_KEEPS_LONGER)[number];
export const retentionShortens = (from: RetentionTier, to: RetentionTier) =>
	RETENTION_KEEPS_LONGER.indexOf(to) < RETENTION_KEEPS_LONGER.indexOf(from);

export const FEEDBACK_MAX_CHARS = 1000;

export const PRESENCE_ROOM = "app";
export const PRESENCE_HEARTBEAT_MS = 30_000;

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
export const WEEKS_BACK_MAX = 52;
export const EVENT_PROMPT_CARRY_MS = 7 * DAY_MS;
export const TELEGRAM_LINK_TTL_MS = 15 * MINUTE_MS;

export const DICTATION_BIT_RATE = 32_000;
export const DICTATION_MAX_TAKE_MS = 180_000;

export const BRIDGE_NAME_MAX_CHARS = 60;
export const BRIDGE_ADDRESS_TERM_MAX_CHARS = 40;

/**
 * What staff and the feedback inbox call each `product_feedback` kind
 * (#1066), in the order admin lists them. The app says "Report a problem",
 * so `bug` reads as Problem; `general` (older Settings feedback) as Other.
 */
export const PRODUCT_FEEDBACK_KIND_LABELS = {
	bug: "Problem",
	concern: "Concern",
	flag: "Flag",
	general: "Other",
	idea: "Idea",
} as const;
export type ProductFeedbackKind = keyof typeof PRODUCT_FEEDBACK_KIND_LABELS;

/**
 * What staff and the escalation alert call where an escalation event was
 * raised (#992). Rows from before #772 have no source and read as Session.
 */
export const ESCALATION_SOURCE_LABELS = {
	gift: "Gift",
	letter: "Letter",
	piece: "Piece",
	session: "Session",
	telegram: "Telegram",
} as const;
export type EscalationSource = keyof typeof ESCALATION_SOURCE_LABELS;

/** What staff and the escalation alert call each trigger type (#992). */
export const ESCALATION_TRIGGER_LABELS = {
	crisis_keywords: "Crisis keywords",
	explicit_crisis_language: "Explicit crisis language",
	implicit_risk_language: "Implicit risk language",
	pattern_escalation: "Pattern across sessions",
	user_requested: "Asked for help",
} as const;
export type EscalationTrigger = keyof typeof ESCALATION_TRIGGER_LABELS;

/** What staff and the escalation alert call each action taken (#992). */
export const ESCALATION_ACTION_LABELS = {
	crisis_line_presented: "Crisis line shown",
	resources_shown: "Support resources shown",
	session_redirected: "Session redirected",
	warm_handoff_offered: "Warm handoff offered",
} as const;
export type EscalationAction = keyof typeof ESCALATION_ACTION_LABELS;

/** The most a reviewer's notes on an escalation event may hold (#992). */
export const ESCALATION_NOTES_MAX = 2000;

/** The stores a minimum supported version is set for, one each. */
export type AppPlatform = "ios" | "android";

const APP_VERSION = /^\d+(\.\d+){0,2}$/;

/** Whether text is an app version staff may set: `1`, `1.20` or `1.20.0`. */
export const isAppVersion = (text: string): boolean => APP_VERSION.test(text);

/**
 * Orders two app versions part by part: negative when `a` is older than `b`,
 * 0 when they match, positive when `a` is newer. A missing part, or one that
 * isn't a number (`0-beta`), reads as 0, so `1.20` matches `1.20.0`.
 */
export function compareAppVersions(a: string, b: string): number {
	const partsA = a.split(".");
	const partsB = b.split(".");
	for (let i = 0; i < Math.max(partsA.length, partsB.length); i++) {
		const diff = versionPart(partsA[i]) - versionPart(partsB[i]);
		if (diff !== 0) {
			return diff;
		}
	}
	return 0;
}

const versionPart = (part: string | undefined): number => {
	const n = Number.parseInt(part ?? "", 10);
	return Number.isNaN(n) ? 0 : n;
};
