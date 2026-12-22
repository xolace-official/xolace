import type { PostHog } from "posthog-react-native";

/**
 * What the app tells PostHog about pieces (#1011): taps, screens and
 * playback. The server sends what it decides (started, blocked, refused,
 * ready, failed, renamed, deleted, the push) from `convex/pieces/analytics.ts`;
 * no event is sent from both sides.
 *
 * Never sent: the description, the lyrics, a title, the sections or plan
 * text, anything from a session or its Understanding, a `sessionId`, or any
 * text a person wrote, even hashed. Only enums, booleans, numbers and the
 * opaque `pieceId` / `pathId`. Each event's keys are allowlisted below, and
 * anything else is dropped before it leaves; a failed capture never breaks
 * what the maker was doing. Rules for every feature: `.agents/rules/analytics.md`.
 */

/** Where a piece was started, as the server's events name it. */
export type PieceOrigin = "make_tab" | "kindling" | "kit";

/** How the maker came into the composer. */
export type ComposerEntry =
	| "make_tab"
	| "kindling"
	| "kit"
	| "make_again"
	| "use_these_words";

/**
 * Where a piece played: a card in the composer's thread or in "Your
 * pieces", the full-screen player, or that player opened from Kindling.
 */
export type ListenSurface = "thread" | "list" | "player" | "kindling";

type Plan = "free" | "plus";
/** Xolace+ status as the app knows it; "loading" sends no plan. */
type KnownPlan = Plan | "loading";
type Outcome = "ready" | "failed";

interface Offer {
	order: number;
	pathId: string;
	topScore?: number;
}
interface Listen {
	first_play: boolean;
	origin?: PieceOrigin;
	pieceId: string;
	surface: ListenSurface;
}

interface PieceClientEvents {
	piece_composer_left: { had_words: boolean };
	/** `plan` is left off while it is still loading, never sent as free. */
	piece_composer_opened: { entry: ComposerEntry; plan?: Plan };
	piece_draft_asked: { what: "description" | "lyrics" | "sections" };
	piece_finished: Listen;
	piece_make_again_tapped: { pieceId: string };
	piece_notice_opened: { outcome: Outcome; via: "push" | "banner" };
	piece_notice_shown: { outcome: Outcome };
	piece_offer_shown: Offer;
	piece_offer_tapped: Offer;
	piece_played: Listen;
	piece_short_shown: {
		entry: ComposerEntry;
		length_s: number;
		plan: Plan;
		price: number;
		short_by: ShortBy;
	};
	piece_shorter_picked: { from_length_s: number; to_length_s: number };
	piece_words_reused: { pieceId: string };
}
type PieceClientEvent = keyof PieceClientEvents;

const OFFER_KEYS = ["order", "pathId", "topScore"] as const;
const LISTEN_KEYS = ["first_play", "origin", "pieceId", "surface"] as const;

/**
 * Every key each event may carry. The `satisfies` keeps it in step with the
 * types above: a key added there and not here fails to compile.
 */
export const PIECE_CLIENT_EVENT_KEYS = {
	piece_composer_left: ["had_words"],
	piece_composer_opened: ["entry", "plan"],
	piece_draft_asked: ["what"],
	piece_finished: LISTEN_KEYS,
	piece_make_again_tapped: ["pieceId"],
	piece_notice_opened: ["outcome", "via"],
	piece_notice_shown: ["outcome"],
	piece_offer_shown: OFFER_KEYS,
	piece_offer_tapped: OFFER_KEYS,
	piece_played: LISTEN_KEYS,
	piece_short_shown: ["entry", "length_s", "plan", "price", "short_by"],
	piece_shorter_picked: ["from_length_s", "to_length_s"],
	piece_words_reused: ["pieceId"],
} as const satisfies {
	[E in PieceClientEvent]: readonly (keyof PieceClientEvents[E])[];
};

type Capture = Pick<PostHog, "capture">;

/** Only the event's allowlisted keys with a value; the rest never leave. */
export function allowlisted<E extends PieceClientEvent>(
	event: E,
	properties: PieceClientEvents[E]
): Record<string, string | number | boolean> {
	const allowed: readonly string[] = PIECE_CLIENT_EVENT_KEYS[event];
	const kept: Record<string, string | number | boolean> = {};
	for (const [key, value] of Object.entries(properties)) {
		if (
			allowed.includes(key) &&
			(typeof value === "string" ||
				typeof value === "number" ||
				typeof value === "boolean")
		) {
			kept[key] = value;
		}
	}
	return kept;
}

function capture<E extends PieceClientEvent>(
	posthog: Capture,
	event: E,
	properties: PieceClientEvents[E]
) {
	try {
		posthog.capture(event, allowlisted(event, properties));
	} catch (error) {
		console.error(`[pieces] ${event} capture failed`, error);
	}
}

/** How far short of a piece's price the balance is, coarsely. */
type ShortBy = "up_to_100" | "up_to_300" | "more";

const SHORT_SMALL = 100;
const SHORT_MEDIUM = 300;

function shortByOf(missing: number): ShortBy {
	if (missing <= SHORT_SMALL) {
		return "up_to_100";
	}
	return missing <= SHORT_MEDIUM ? "up_to_300" : "more";
}

type StoredOrigin = "make" | "kindling" | "kit";

/** A piece's origin as the server stores it, as the events name it. */
const originOf = (origin: StoredOrigin | undefined): PieceOrigin | undefined =>
	origin === "make" ? "make_tab" : origin;

/** What a play or finish says of a piece (#1011), wherever it played. */
export const listenOf = (
	piece: { _id: string; origin?: StoredOrigin },
	surface: ListenSurface,
	firstPlay: boolean
): Listen => ({
	first_play: firstPlay,
	origin: originOf(piece.origin),
	pieceId: piece._id,
	surface,
});

export const trackOfferShown = (posthog: Capture, offer: Offer) =>
	capture(posthog, "piece_offer_shown", offer);

export const trackOfferTapped = (posthog: Capture, offer: Offer) =>
	capture(posthog, "piece_offer_tapped", offer);

export const trackComposerOpened = (
	posthog: Capture,
	entry: ComposerEntry,
	plan: KnownPlan
) =>
	capture(posthog, "piece_composer_opened", {
		entry,
		...(plan !== "loading" && { plan }),
	});

export const trackComposerLeft = (posthog: Capture, hadWords: boolean) =>
	capture(posthog, "piece_composer_left", { had_words: hadWords });

export const trackDraftAsked = (
	posthog: Capture,
	what: PieceClientEvents["piece_draft_asked"]["what"]
) => capture(posthog, "piece_draft_asked", { what });

export const trackMakeAgainTapped = (posthog: Capture, pieceId: string) =>
	capture(posthog, "piece_make_again_tapped", { pieceId });

export const trackWordsReused = (posthog: Capture, pieceId: string) =>
	capture(posthog, "piece_words_reused", { pieceId });

export const trackShortShown = (
	posthog: Capture,
	short: {
		entry: ComposerEntry;
		lengthS: number;
		plan: Plan;
		price: number;
		total: number;
	}
) =>
	capture(posthog, "piece_short_shown", {
		entry: short.entry,
		length_s: short.lengthS,
		plan: short.plan,
		price: short.price,
		short_by: shortByOf(short.price - short.total),
	});

export const trackShorterPicked = (
	posthog: Capture,
	fromLengthS: number,
	toLengthS: number
) =>
	capture(posthog, "piece_shorter_picked", {
		from_length_s: fromLengthS,
		to_length_s: toLengthS,
	});

export const trackPlayed = (posthog: Capture, listen: Listen) =>
	capture(posthog, "piece_played", listen);

export const trackFinished = (posthog: Capture, listen: Listen) =>
	capture(posthog, "piece_finished", listen);

export const trackNoticeShown = (posthog: Capture, outcome: Outcome) =>
	capture(posthog, "piece_notice_shown", { outcome });

export const trackNoticeOpened = (
	posthog: Capture,
	via: "push" | "banner",
	outcome: Outcome
) => capture(posthog, "piece_notice_opened", { outcome, via });
