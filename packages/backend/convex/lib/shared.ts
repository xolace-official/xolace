export const ERROR_CODES = {
	/** Signed in, but suspended, or being deleted. */
	accountInactive: "account_inactive",
	/** Staff editing an announcement that someone else changed meanwhile. */
	announcementChanged: "announcement_changed",
	/** Staff editing an announcement that is deleted. */
	announcementDeleted: "announcement_deleted",
	/** They asked this Xolacer, who said not now: `until` is when they can ask again. */
	chatAskCooldown: "decline_cooldown",
	/** Asking for a chat with themself. */
	chatAskSelf: "own_profile",
	/** Xolace took chat off this person's account for good. */
	chatBanned: "banned",
	/** One of the two blocked the other. Shown as ended: never say who. */
	chatBlocked: "blocked",
	/** An edit of a message the others got over 15 minutes ago. */
	chatEditTooLate: "edit_too_late",
	/** A message with nothing in it. */
	chatEmpty: "empty",
	/** The conversation is closed for good. */
	chatEnded: "ended",
	/** A message sent again under a key that already carries other words. */
	chatIdempotencyConflict: "IDEMPOTENCY_CONFLICT",
	/** Xolace's moderators stopped everyone from sending in this conversation. */
	chatLocked: "locked",
	/** A message that isn't there, or that the caller can't react to: they read the same. */
	chatMessageUnavailable: "message_unavailable",
	/** What a build from before Chat v1 can't do once chat has moved. */
	chatMoved: "chat_moved",
	/** A reaction that isn't exactly one emoji. */
	chatNotAnEmoji: "not_an_emoji",
	/** A conversation that isn't there, or isn't the caller's: they read the same. */
	chatNotFound: "chat_not_found",
	/** Chat v1 while `CHAT_V1_LIVE` is off, and on a new account that waits to be checked. */
	chatNotLive: "not_live",
	/** A chat this person can't rate, or can't any more. It never says why. */
	chatNotRateable: "not_rateable",
	/** A message deleted too long ago to report: its words aren't held any more. */
	chatNotReportable: "not_reportable",
	/** A Xolacer who can't be asked now. It never says why: full, paused, or blocked. */
	chatNotTaking: "not_taking",
	/** Something in a Xolacer chat that only its Xolacer can do: rest it, or end it. */
	chatOnlyXolacer: "only_xolacer",
	/** This person has as many requests waiting as they can. */
	chatPendingLimit: "pending_limit",
	/** The message a reply quotes isn't in this conversation, or isn't theirs to see. */
	chatQuoteUnavailable: "quote_unavailable",
	/** A conversation this person may read but not write in, such as announcements. */
	chatReadOnly: "read_only",
	/** A request that is gone, already answered, or not this Xolacer's to answer. */
	chatRequestGone: "chat_request_gone",
	chatResting: "resting",
	/** Xolace stopped this person from sending in any chat, `until` a time. */
	chatRestricted: "restricted",
	/** The seeker has as many chats open as they can. */
	chatSeekerLimit: "seeker_limit",
	/** A message over 4,000 characters, as a person counts them. */
	chatTooLong: "too_long",
	/** The phone wrote this as someone other than who is signed in: it keeps it, unsent. */
	chatWrongAccount: "wrong_account",
	/** The Xolacer has as many chats open as they can. */
	chatXolacerFull: "xolacer_full",
	/** The Xolacer left this chat, so it can't be asked for again. */
	chatXolacerLeft: "xolacer_left",
	/** A gift someone already claimed. */
	/** An outage left a reflection unread, so nothing checked it for risk: offer help with the retry. */
	entryUnread: "entry_unread",
	giftAlreadyClaimed: "gift_already_claimed",
	/** A gift staff cancelled or its giver was refunded for. */
	giftCancelled: "gift_cancelled",
	/** No gift has this code, or what was typed can't be one. */
	giftCodeUnknown: "gift_code_unknown",
	/** The caller gave this gift: a gift is for someone else. */
	giftOwn: "gift_own",
	/**
	 * A Plus month for someone who has Plus, or a gifted month running. No
	 * longer sent. Kept so the code stays reserved and never means anything
	 * else.
	 */
	giftPlusActive: "gift_plus_active",
	/** A gift's name or note over its limit. */
	giftSignatureTooLong: "gift_signature_too_long",
	invalidPieceTitle: "invalid_piece_title",
	/**
	 * A correction naming something on their Never learn list:
	 * Xolace keeps none of it until they clear the entry.
	 */
	memoryCorrectionNeverLearn: "memory_correction_never_learn",
	/**
	 * A correction memory can't keep: empty, a feeling, or holding a
	 * number or address it never keeps.
	 */
	memoryCorrectionRefused: "memory_correction_refused",
	/** A memory item that is gone, forgotten or not theirs. */
	memoryItemGone: "memory_item_gone",
	/** A topic to forget that names nothing, or is too long. */
	memoryTopicRefused: "memory_topic_refused",
	/** The server has no session for the call. */
	notAuthenticated: "not_authenticated",
	/** Only Xolace+ allows this: for a track, unless it's a twig in the caller's active kindling (ADR 0021). */
	plusRequired: "plus_required",
	profileNotFound: "profile_not_found",
	rateLimited: "rate_limited",
	reflectionRateLimited: "reflection_rate_limited",
	safeguardRejected: "content_policy_violation",
	swapLimitReached: "swap_limit_reached",
	swapNotAllowed: "swap_not_allowed",
	/** A photo that never finished uploading, or is gone. */
	uploadNotFound: "upload_not_found",
	/** Signed in, but Xolace hasn't made their account yet. */
	userNotFound: "user_not_found",
	/** Something only an approved Xolacer can do. */
	xolacerOnly: "not_a_xolacer",
	/** A Xolacer's profile without a name, a bio, a photo or a tag can't be published. */
	xolacerProfileIncomplete: "xolacer_profile_incomplete",
	/** A Xolacer who hasn't begun a profile. */
	xolacerProfileMissing: "xolacer_profile_missing",
	/** A name or a bio over its limit. */
	xolacerProfileTooLong: "xolacer_profile_too_long",
	xolacerTooManyTags: "xolacer_too_many_tags",
} as const;
export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];
export type SessionErrorCode =
	| typeof ERROR_CODES.entryUnread
	| typeof ERROR_CODES.reflectionRateLimited
	| typeof ERROR_CODES.safeguardRejected;

export const STREAK_MILESTONES = [7, 30, 100] as const;
export const STREAK_MILESTONE_EVERY = 100;

export function isStreakMilestone(streak: number): boolean {
	const last = Math.max(...STREAK_MILESTONES);
	return (
		(STREAK_MILESTONES as readonly number[]).includes(streak) ||
		(streak > last && streak % STREAK_MILESTONE_EVERY === 0)
	);
}

export const BADGE_PIN_LIMIT = 3;
export const LIBRARY_HELPED_FLOOR = 15;

/** The longest chat message, in characters as a person counts them. */
export const CHAT_MESSAGE_MAX_CHARS = 4000;
/** Why a person reports another or their message, in the order they are offered. */
export const CHAT_REPORT_REASONS = [
	"harassment",
	"sexual_content",
	"contact_details",
	"money",
	"safety_concern",
	/** Only a seeker can say it, and only of a Xolacer. */
	"outside_role",
	/** The one that needs words of their own. */
	"something_else",
] as const;
export type ChatReportReason = (typeof CHAT_REPORT_REASONS)[number];
/** Those words, counted as a message's are. */
export const CHAT_REPORT_TEXT_MAX_CHARS = 1000;
/** What staff read for each of those reasons. */
export const CHAT_REPORT_REASON_LABELS = {
	contact_details: "Asked for contact details, or to talk elsewhere",
	harassment: "Harassment or bullying",
	money: "Asked for money, or tried to sell",
	outside_role: "Acted outside their role",
	safety_concern: "Worried about their safety",
	sexual_content: "Sexual content",
	something_else: "Something else",
} as const satisfies Record<ChatReportReason, string>;
/** And for what the safety check found. The two share some names. */
export const CHAT_CHECK_REASON_LABELS = {
	contact_details: "Contact details",
	minors: "Harm to someone under 18",
	other: "Other harm",
	sexual_content: "Sexual content",
	threat: "Threat",
	violence: "Violence",
} as const;
/** How soon staff look at a report, by its place in the queue. */
export const CHAT_REPORT_DUE_HOURS = {
	normal: 72,
	severe: 24,
	xolacer: 24,
} as const;
/** How long what a report keeps of the chat stays, once it is closed. */
export const CHAT_REPORT_COPY_DAYS = 30;
/** How long staff can stop someone sending in chat, by the length they pick. */
export const CHAT_RESTRICTION_DAYS = { day: 1, month: 30, week: 7 } as const;
/** The longest staff note on a chat report, as JavaScript counts it. */
export const CHAT_REPORT_NOTE_MAX_CHARS = 2000;
/** An announcement's title, counted the same way. Its text may be as long as a message. */
export const ANNOUNCEMENT_TITLE_MAX_CHARS = 80;
/** The most links in one announcement. */
export const ANNOUNCEMENT_LINKS_MAX = 20;
const ANNOUNCEMENT_LINK_MAX_CHARS = 2000;
/**
 * The screens an announcement may open, by path. Each is there for everyone, whatever they have
 * done or bought, and does nothing by itself as it opens. A build knows only those it was made with
 * and says it can't open another, so one may be added here, and `library/<slug>` is one too.
 */
export const ANNOUNCEMENT_SCREENS = [
	"today",
	"explore",
	"explore/library",
	"make",
	"you",
	"letters",
	"quotes",
	"kindling",
	"moments",
	"achievements",
	"feedback",
	"crisis-resources",
	"settings/notifications",
] as const;
const LINK_SITE =
	"(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\\.)+[A-Za-z][A-Za-z0-9-]*";
/** Plain characters only: no space, nothing invisible, and no backslash, which reads as a slash. */
const LINK_REST = "[!-[\\]-~]*";
const WEB_LINK = new RegExp(
	`^https://${LINK_SITE}(?::\\d{1,5})?(?:[/?#]${LINK_REST})?$`
);
const MAIL_LINK = new RegExp(
	`^mailto:[A-Za-z0-9._+-]+@${LINK_SITE}(?:\\?${LINK_REST})?$`
);
const SCREEN_LINK = /^xolace:\/\/([a-z0-9/-]+)$/;
const LIBRARY_ENTRY = /^library\/[a-z0-9-]+$/;

/** Where an announcement's link goes: out of the app, or to one of its screens. */
export type AnnouncementLink =
	| { kind: "mail" | "web"; url: string }
	| { kind: "screen"; path: string };

/**
 * What this address opens, or null for one no announcement may have. The server refuses to publish
 * it, admin says so first, and the app doesn't open it. It is matched whole, exactly as written:
 * what is only nearly right, like a scheme in capitals, is refused and never put right.
 */
export function announcementLinkOf(url: string): AnnouncementLink | null {
	if (url.length > ANNOUNCEMENT_LINK_MAX_CHARS) {
		return null;
	}
	if (WEB_LINK.test(url)) {
		return { kind: "web", url };
	}
	if (MAIL_LINK.test(url)) {
		return { kind: "mail", url };
	}
	const path = SCREEN_LINK.exec(url)?.[1] ?? "";
	return (ANNOUNCEMENT_SCREENS as readonly string[]).includes(path) ||
		LIBRARY_ENTRY.test(path)
		? { kind: "screen", path }
		: null;
}
/** Some of an announcement's words, and what they open. */
export interface AnnouncementRun {
	/** Where they start in the text. */
	at: number;
	link: AnnouncementLink | null;
	words: string;
}

/**
 * An announcement's text, cut where its links start and end, for the app to draw and admin to
 * preview. A link this build can't read, or one that isn't on words of its own, is plain words.
 */
export function announcementRuns(
	text: string,
	links: readonly { end: number; start: number; url?: string }[]
): AnnouncementRun[] {
	const runs: AnnouncementRun[] = [];
	let from = 0;
	const cutAt = (to: number, link: AnnouncementLink | null) => {
		if (to > from) {
			runs.push({ at: from, link, words: text.slice(from, to) });
			from = to;
		}
	};
	for (const { end, start, url } of links) {
		const link = announcementLinkOf(url ?? "");
		if (link && start >= from && end > start && end <= text.length) {
			cutAt(start, null);
			cutAt(end, link);
		}
	}
	cutAt(text.length, null);
	return runs;
}
/** How long a message can be edited, from when the others got it. */
export const CHAT_EDIT_WINDOW_MS = 15 * 60_000;
/** The most requests a seeker can have waiting on Xolacers. */
export const MAX_PENDING_REQUESTS = 2;
export const QUOTE_REPLY_MAX_CHARS = 500;
/** The longest correction to a memory item kept: one sentence, as an item is. */
export const MEMORY_CORRECTION_MAX_CHARS = 280;

/** The longest topic a user may ask Xolace to forget. */
export const MEMORY_TOPIC_MAX_CHARS = 120;

/** The most users one memory backfill plan may name. Admin only. */
export const MEMORY_BACKFILL_MAX_NAMED_USERS = 500;

export const REFLECTION_INPUT_MAX_CHARS = 5000;
/** Feeling words a reflection may carry alongside (or instead of) its text. */
export const REFLECTION_MAX_TEXTURES = 4;
export const REFINEMENT_MAX_TURNS = 2;
export const EXERCISE_MAX_SWAPS = 2;

const SPOKEN_CHARACTER = /[\p{L}\p{N}]/u;
export const hasSpokenContent = (text: string): boolean =>
	SPOKEN_CHARACTER.test(text);

/** Not a space, a control, or a character drawn as nothing (zero-width, fillers, joiners). */
const VISIBLE_CHARACTER =
	/[^\s\u2800\uFFF9-\uFFFB\p{Cc}\p{Default_Ignorable_Code_Point}]/u;
/** Whether a chat message shows anything. An emoji does, whatever joins its parts. */
export const hasVisibleText = (text: string): boolean =>
	VISIBLE_CHARACTER.test(text);

export const VOICE_SLUGS = ["sage", "wren", "vesper", "ash"] as const;
export type VoiceSlug = (typeof VOICE_SLUGS)[number];
export const isVoiceSlug = (slug: string | undefined): slug is VoiceSlug =>
	(VOICE_SLUGS as readonly (string | undefined)[]).includes(slug);
export const TALK_FALLBACK_VOICE: VoiceSlug = "vesper";
export const COMPANION_FALLBACK_NAME = "Ember";

export const TALK_DEMO_LINE_MAX_CHARS = 1000;
/**
 * Fewer credits than this (1 credit = 1 talk second) and a talk or "Say
 * more" can't start: the server throws `talk_time_used`, the app
 * offers "More talk time" instead. A shipped build keeps its value, so it
 * may only move down: a build holding a higher one hides talk a little early.
 */
export const TALK_MIN_TO_START = 120;
/**
 * 1 credit = 1 talk second: what a client divides by to show
 * credits as talk minutes.
 */
export const TALK_CREDITS_PER_MINUTE = 60;
/**
 * The credit pack catalogue: store product id → the credits its pack
 * grants. The server grants only these, and the app offers only these, so a
 * product in the store's `credits` offering but not here is never sold. A
 * shipped build keeps its copy: add packs freely, but take one out of the
 * store's offering before removing it here.
 */
export const CREDIT_PACKS: Readonly<Record<string, number>> = {
	xolace_credits_240: 240,
	xolace_credits_1200: 1200,
	xolace_credits_3600: 3600,
};
/** What one gift product gives whoever claims it. */
export type GiftProduct =
	| { kind: "credits"; credits: number }
	| { kind: "plus_month" };
/**
 * The gift catalogue: store product id → what its gift gives. Its
 * own products, never a pack's, so the pack grant can't credit a giver;
 * each credit gift is priced like its pack. The server records
 * only these and the app sells only these. A shipped build keeps its copy:
 * add gifts freely, but take one out of the store's offering before
 * removing it here. The Plus month is attached to no entitlement in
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
 * A gift code's characters: 8 digits and 23 letters, none mistaken
 * for another when read or typed (no 0/O, no 1/I/L). A shipped build keeps
 * its copy to check what's typed: never take a character out.
 */
export const GIFT_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
/** A gift code's length, and its groups for reading out: "K7QX-29PM". */
export const GIFT_CODE_LENGTH = 8;
export const GIFT_CODE_GROUP = 4;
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
 * The longest name and note a giver may sign a gift with, in UTF-16
 * units as a text field counts them, after trimming. The server refuses
 * longer. A shipped build keeps its copy: may only grow.
 */
export const GIFT_NAME_MAX_CHARS = 40;
export const GIFT_NOTE_MAX_CHARS = 200;
/** The name and note a giver signs a gift with; either may be absent. */
export interface GiftSignature {
	name?: string;
	note?: string;
}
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
 * A piece's lengths, in seconds: 30 s, 1, 2 and 3 min, nothing else.
 * The server refuses any other. A shipped build keeps its list: add a length
 * on the server before any build offers it.
 */
export const PIECE_LENGTHS_S = [30, 60, 120, 180] as const;
export type PieceLengthS = (typeof PIECE_LENGTHS_S)[number];
/**
 * What a piece costs: 100 credits a minute, for free and Plus alike.
 * The app shows `piecePrice` before generate; the server computes it again
 * and refuses a generate whose shown price differs, so a build holding an
 * old price is told the new one, never charged it unseen.
 */
export const PIECE_CREDITS_PER_MINUTE = 100;
const SECONDS_PER_MINUTE = 60;
export const piecePrice = (lengthS: number): number =>
	Math.round((lengthS * PIECE_CREDITS_PER_MINUTE) / SECONDS_PER_MINUTE);
/** A piece's description, at its longest after trimming. */
export const PIECE_DESCRIPTION_MAX_CHARS = 1000;
/**
 * A piece's lyrics, at their longest after trimming: room for a
 * 3-minute song's verses and choruses. May only grow: a shipped build
 * caps its field at the value it was built with.
 */
export const PIECE_LYRICS_MAX_CHARS = 3000;
/**
 * A piece's title as its maker renames it, at its longest after
 * trimming. May only grow: a shipped build caps its field at this value.
 */
export const PIECE_TITLE_MAX_CHARS = 60;
/**
 * The pushes telling a maker a piece is ready or didn't come through,
 * as their `data.type`: the app suppresses them in the foreground
 * and opens the thread on a tap. Only append: a shipped build knows the
 * ones it was built with, and sends any other tap home.
 */
export const PIECE_NOTICE_TYPES = ["piece_ready", "piece_failed"] as const;
export type PieceNoticeType = (typeof PIECE_NOTICE_TYPES)[number];
/**
 * A maker's section plan, within ElevenLabs' composition-plan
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
const SECTION_MIN_MS = 3000;
const SECTION_MAX_MS = 120_000;

const clampSection = (ms: number) =>
	Math.min(SECTION_MAX_MS, Math.max(SECTION_MIN_MS, ms));

/**
 * Section lengths in the given shares that add up to `targetMs` exactly,
 * each within ElevenLabs' 3–120 s; undefined when they can't.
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
	for (let i = fitted.length - 1; i >= 0 && left !== 0; i--) {
		const next = clampSection(fitted[i] + left);
		left -= next - fitted[i];
		fitted[i] = next;
	}
	return left === 0 ? fitted : undefined;
}
/**
 * How many chunks each section is made in: one, or more when its
 * share of `targetMs` is past ElevenLabs' 120 s, each with the part's name
 * and styles.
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
 * `sectionSplits` gives it; undefined when they can't fit.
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
 * The most one goodwill grant can give: 60 talk minutes, the biggest
 * credit pack. More needs a second grant with its own reason. Admin only.
 */
export const GOODWILL_MAX_CREDITS = 3600;
/** A goodwill grant's reason, at its longest after trimming. */
export const GOODWILL_REASON_MAX_CHARS = 500;
/**
 * The monthly music ceiling staff may set, in whole minutes: at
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
/** An opening question staff write, as a person counts its characters. */
export const OPENING_QUESTION_MAX_CHARS = 120;
/** A question as it is saved, on one line, and its length. */
export function openingQuestionLine(text: string) {
	const line = text.trim().replace(/\s+/g, " ");
	return { length: Array.from(line).length, line };
}

const AFTERNOON_FROM = 12;
const EVENING_FROM = 17;
/** Until then it is still the evening before, for someone with night mode off. */
const MORNING_FROM = 4;

/** Which part of the day an hour (0 to 23) of someone's own clock is, for the opening questions kept for one. */
export function openingTimeAt(hour: number) {
	if (hour < MORNING_FROM || hour >= EVENING_FROM) {
		return "evening";
	}
	return hour < AFTERNOON_FROM ? "morning" : "afternoon";
}

export const EVENT_PROMPT_CARRY_MS = 7 * DAY_MS;
export const TELEGRAM_LINK_TTL_MS = 15 * MINUTE_MS;

export const DICTATION_BIT_RATE = 32_000;
export const DICTATION_MAX_TAKE_MS = 180_000;

export const BRIDGE_NAME_MAX_CHARS = 60;
export const BRIDGE_ADDRESS_TERM_MAX_CHARS = 40;

/** The whole minutes an installer may set a kit's timer item to (#1235). */
export const KIT_TIMER_MINUTES = { max: 120, min: 1 } as const;

/**
 * What a kit someone makes may hold (#1183, #1238): its name, its "for when…"
 * line, 1–3 needs, 3–8 items, and each item's words. Save refuses past these.
 */
export const KIT_LIMITS = {
	/** The first name a maker gives when they share by link (#1240). */
	firstNameMaxChars: 30,
	forWhenMaxChars: 140,
	itemFieldMaxChars: 200,
	itemsMax: 8,
	itemsMin: 3,
	nameMaxChars: 40,
	needsMax: 3,
	needsMin: 1,
	noteMaxChars: 280,
	stepMaxChars: 140,
	stepsMax: 6,
} as const;

/**
 * The campuses a maker can show beside their first name on the shelf (#1244),
 * as the credit reads: picked, never typed, so it can't hold anything else.
 *
 * PLACEHOLDER: these three stand in until the owner sends the real list. Replace
 * them before `KITS_ENABLED` is turned on in production.
 */
export const KIT_CAMPUSES = [
	"KNUST",
	"University of Ghana",
	"Ashesi University",
] as const;

/**
 * The wording of the three consents a maker gives before a review (#1244). The
 * app sends the version it showed; add one here when the wording changes.
 */
export const KIT_CONSENT_VERSIONS = ["shelf.v1"] as const;

/** What an admin types about the partner a kit is made with (#1246). */
export const KIT_PARTNER_LIMITS = {
	keptAtMaxChars: 200,
	nameMaxChars: 60,
} as const;

/** Reviewing a kit for the shelf (#1193). */
export const KIT_REVIEW = {
	/** What a maker writes when they appeal a rejection (#1245). */
	appealNoteMaxChars: 500,
	/** A submission is decided within this. */
	dueMs: 3 * DAY_MS,
	noteMaxChars: 500,
	/** The version at the top of `docs/support-kits/review-rules.md`. */
	rulesVersion: "1",
} as const;

/**
 * Why a kit isn't on the shelf yet, by reason code: what the maker reads and
 * the reviewer picks from, but for `content_gone`, which the server gives. Each
 * is a rule in the review rules.
 */
export const KIT_REVIEW_REASONS = {
	content_gone: "Something it opens isn't on Xolace any more",
	eating_disorders: "It touches on eating disorders in a way we can't share",
	extreme_cold: "It uses extreme cold, like an ice bath",
	fasting: "It's about fasting or eating less",
	health_claim: "It promises a health result, or says therapy or treatment",
	medication: "It's about starting, stopping or changing medication",
	names_condition: "It names a health condition as what it helps with",
	names_person: "It names or points to someone",
	self_harm: "It touches on suicide or self-harm in a way we can't share",
	something_else: "Something else, in the note",
	substances: "It uses supplements, herbs, alcohol, drugs or caffeine as a fix",
} as const;
export type KitReviewReason = keyof typeof KIT_REVIEW_REASONS;

/**
 * Why a kit, or one item of it, was taken down (#1248, #1193): only what's banned
 * for everyone, child safety and what's illegal. The maker reads these too.
 */
export const KIT_TAKEDOWN_REASONS = {
	child_safety: "It puts children or teens at risk",
	eating_disorders: KIT_REVIEW_REASONS.eating_disorders,
	illegal: "It's against the law, or helps someone break it",
	self_harm: KIT_REVIEW_REASONS.self_harm,
} as const;
export type KitTakedownReason = keyof typeof KIT_TAKEDOWN_REASONS;

/** Every reason a maker may read, whatever was decided. */
export const KIT_WHY_REASONS = {
	...KIT_REVIEW_REASONS,
	...KIT_TAKEDOWN_REASONS,
} as const;
export type KitWhyReason = keyof typeof KIT_WHY_REASONS;

/** Reporting a kit, and what follows (#1247, #1193). */
export const KIT_REPORT = {
	/** This many delistings within `pauseWindowMs` pause a maker's submissions. */
	delistingsToPause: 3,
	/** A report is decided within this, */
	dueMs: 3 * DAY_MS,
	emailMaxChars: 254,
	noteMaxChars: 500,
	pauseWindowMs: 90 * DAY_MS,
	/** and a serious one, which delists the kit meanwhile, within this. */
	seriousDueMs: DAY_MS,
} as const;

/**
 * What a kit can be reported for: the list in the review rules, as staff read it.
 * An app asks in its own friendlier words and sends one of these.
 */
export const KIT_REPORT_REASONS = {
	child_safety: "Child safety",
	dangerous_advice: "Dangerous advice",
	eating_disorders: "Eating disorders",
	harassment: "Harassment",
	medical_claims: "Medical claims",
	private_info: "Someone's private information",
	self_harm: "Suicide or self-harm",
	something_else: "Something else",
} as const;
export type KitReportReason = keyof typeof KIT_REPORT_REASONS;

/** The ones that take a kit off the shelf before anyone has looked. */
export const KIT_SERIOUS_REPORT_REASONS = [
	"self_harm",
	"eating_disorders",
	"dangerous_advice",
	"child_safety",
] as const satisfies readonly KitReportReason[];

/** What the team writes on the shelf (#1237), kept short enough for a phone. */
export const KIT_SHELF_LIMITS = {
	/** Also the most the season's pick holds: a rail shows no more. */
	kitsPerRail: 10,
	lineMaxChars: 80,
	needLabelMaxChars: 24,
	titleMaxChars: 40,
} as const;

/**
 * How a kit's maker reads its people (#1254): from `from` of them, as the band they
 * fill, and past `bandsTo` to the nearest 10.
 */
export const KIT_NUMBERS = { bandsTo: 50, from: 5 } as const;

/** What admin's Watch flags for the team to look at (#1255): neither stops anything. */
export const KIT_WATCH = {
	/** A crisis this near a stress experiment, before or after it. */
	crisisWithinHours: 24,
	/** An item this many people felt worse after. */
	heavierPeople: 3,
} as const;

/** The fixed set of kit covers, by key; an app draws a key it doesn't know as the first. */
export const KIT_COVER_KEYS = [
	"dawn",
	"ember",
	"fern",
	"dusk",
	"clay",
	"stone",
] as const;

/**
 * What staff and the feedback inbox call each `product_feedback` kind,
 * in the order admin lists them.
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
 * raised. Rows from before #772 have no source and read as Session.
 */
export const ESCALATION_SOURCE_LABELS = {
	chat: "Chat",
	gift: "Gift",
	kit: "Support kit",
	letter: "Letter",
	piece: "Piece",
	session: "Session",
	telegram: "Telegram",
} as const;
export type EscalationSource = keyof typeof ESCALATION_SOURCE_LABELS;

/** What staff and the escalation alert call each trigger type. */
export const ESCALATION_TRIGGER_LABELS = {
	crisis_keywords: "Crisis keywords",
	explicit_crisis_language: "Explicit crisis language",
	implicit_risk_language: "Implicit risk language",
	pattern_escalation: "Pattern across sessions",
	reported_concern: "Someone in the chat is worried",
	user_requested: "Asked for help",
} as const;
export type EscalationTrigger = keyof typeof ESCALATION_TRIGGER_LABELS;

/** What staff and the escalation alert call each action taken. */
export const ESCALATION_ACTION_LABELS = {
	crisis_line_presented: "Crisis line shown",
	help_card_not_shown: "Help card not shown",
	resources_shown: "Support resources shown",
	session_redirected: "Session redirected",
	warm_handoff_offered: "Warm handoff offered",
} as const;
export type EscalationAction = keyof typeof ESCALATION_ACTION_LABELS;

/** The most a reviewer's notes on an escalation event may hold. */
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
