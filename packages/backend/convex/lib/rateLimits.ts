import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";

const DAY = 24 * HOUR;

// Plus overrides — passed as an inline `config` override at the call site
// (the free-tier config below stays the registered default). Session
// initiation is deliberately NOT a fixed ratio: free is a 2/hour taste,
// Plus is the "reflect whenever you need to" promise.
export const SESSION_INITIATE_LIMITS_PLUS = {
	capacity: 5,
	kind: "token bucket",
	period: HOUR,
	rate: 10,
} as const;
export const AI_MIRROR_LIMITS_PLUS = {
	capacity: 4,
	kind: "token bucket",
	period: HOUR,
	rate: 16,
} as const;

// Trusted Bridge drafts. The bucket counts Anthropic CALLS, not drafts: the
// product promise is 1 draft/day free and 5/day Plus, each with one free
// regeneration (change the recipient, try again). A call that fails or returns
// empty is refunded, so a user never loses a draft to our error.
//
// Anything user-facing must divide by BRIDGE_CALLS_PER_DRAFT — "2 calls left"
// is one draft plus its retry, and rendering it as two drafts is a lie.
export const BRIDGE_CALLS_PER_DRAFT = 2;
export const BRIDGE_DRAFTS_FREE = 1;
export const BRIDGE_DRAFTS_PLUS = 5;

export const BRIDGE_DRAFT_LIMITS_PLUS = {
	kind: "fixed window",
	period: DAY,
	rate: BRIDGE_DRAFTS_PLUS * BRIDGE_CALLS_PER_DRAFT,
} as const;

export const rateLimiter = new RateLimiter(components.rateLimiter, {
	// achievement (#700) — at most one badge push in any 24h (a one-token
	// bucket, so no window boundary lets two through), its own bucket so a
	// same-day nudge can't swallow it. The check batches what's unseen into it.
	achievement: { capacity: 1, kind: "token bucket", period: DAY, rate: 1 },

	// AI mirror generation — main cost control
	aiMirrorRequest: { capacity: 2, kind: "token bucket", period: HOUR, rate: 8 },

	// Trusted Bridge draft generation — free tier default (1 draft + 1 retry).
	// Plus widens the same bucket via BRIDGE_DRAFT_LIMITS_PLUS at the call site.
	bridgeDraft: {
		kind: "fixed window",
		period: DAY,
		rate: BRIDGE_DRAFTS_FREE * BRIDGE_CALLS_PER_DRAFT,
	},

	// Safety concerns — SEPARATE bucket so an abuse report is never refused
	// because the reporter spent the day sending feature ideas. The
	// productFeedback rationale does not transfer: a concern is reached from an
	// overflow menu on a specific person, not from a shake. 2/day is
	// deliberately low — genuine concerns are rare, and a low ceiling stops the
	// form being a useful mass-reporting tool. A user with trouble in two
	// threads plus one mis-send is locked out for 24h; that is why the rejection
	// points at support rather than at tomorrow.
	concernReport: { kind: "fixed window", period: DAY, rate: 2 },

	// A credit pack claim (#968): each asks RevenueCat's REST API, whose rate
	// limit is per project. A claim runs once after each purchase; this is
	// room for a few retries, not a loop.
	creditPackClaim: {
		capacity: 5,
		kind: "token bucket",
		period: HOUR,
		rate: 20,
	},

	// daily_quote (B19) — one a day, its own bucket so it never spends a
	// gentle return's. 20 hours, not a day: a clock change brings the next
	// slot round in 23, and a day-long bucket would drop it.
	dailyQuote: { capacity: 1, kind: "token bucket", period: 20 * HOUR, rate: 1 },

	// Data wipe — once per 7 days (wipeInProgress flag handles in-flight dedup)
	dataWipe: { kind: "fixed window", period: 7 * DAY, rate: 1 },

	// domain_unlock (#523) — at most one missed-unlock push in any 7 days
	// (a one-token bucket, so no window boundary lets two through), its own
	// bucket so a same-day nudge can't swallow it.
	domainUnlock: { capacity: 1, kind: "token bucket", period: 7 * DAY, rate: 1 },

	// Event check-ins (#1084): one a day however many events fall on it. Its
	// own bucket, so a gentle return or pattern nudge that spent the shared
	// `notification` one never stops it; it spends that one too when free.
	eventCheckIn: { kind: "fixed window", period: DAY, rate: 1 },

	// Acute follow-up (safeguard crisis) — the presence-check workflow fires
	// TWICE inside ~5h (nudge #1 at 45m, nudge #2 ~4h later). The 1/day
	// followUpNudge cap would silently drop that second presence check, which
	// for a crisis tier reads as abandonment. Give acute its own budget sized
	// for both nudges plus a little headroom for a same-day supersede re-trigger.
	followUpAcute: { kind: "fixed window", period: DAY, rate: 3 },

	// Follow-up nudge (elevated / standard tiers) — SEPARATE bucket so a
	// follow-up check-in never starves (or is starved by) gentle_return /
	// pattern_nudge. These tiers space their two nudges >=24h apart, so a
	// 1 per 24h per profile cap is the right gentle guard.
	followUpNudge: { kind: "fixed window", period: DAY, rate: 1 },

	// General settings feedback — 5 per 24h per profile
	generalFeedback: { kind: "fixed window", period: DAY, rate: 5 },

	// Looking up or claiming a gift by its code (#1025), right or wrong, so
	// codes can't be guessed: 31^8 codes at 10 tries an hour per person.
	// Seeing a gift and claiming it is two tries, so a few gifts at once fit.
	giftClaim: { capacity: 10, kind: "token bucket", period: HOUR, rate: 10 },

	// ...then in one backstop every visitor shares, for guessing spread over
	// many addresses or a leaked secret: at 1,000 an hour among 31^8 codes,
	// even with 10,000 gifts unclaimed the first lucky guess takes about ten
	// years. Past it, the page still shows the code and the store buttons.
	giftLookup: { capacity: 300, kind: "token bucket", period: HOUR, rate: 1000 },

	// The public gift page's lookup (#1037), called only by the website with
	// the visitor's address: each visitor's looks count in their own bucket
	// first, right or wrong, before the code is read. Room to open a gift,
	// refresh it, and mistype a code a few times.
	giftLookupVisitor: {
		capacity: 10,
		kind: "token bucket",
		period: HOUR,
		rate: 20,
	},

	// Recording a gift right after its purchase (#1024): asks RevenueCat's
	// REST API like a pack claim, with the same room for a few retries.
	giftPurchaseRecord: {
		capacity: 5,
		kind: "token bucket",
		period: HOUR,
		rate: 20,
	},

	// Checking a gift's name and note before payment (#1026): two model
	// calls each, like a letter's check. Room to edit a refused note a few
	// times, not to use the check as a free classifier.
	giftSignatureCheck: {
		capacity: 10,
		kind: "token bucket",
		period: HOUR,
		rate: 20,
	},

	// Intake v2's first answer (#708): two model calls and moderation per read.
	// A first answer, one follow-up and a few "say it again"s fit; past it the
	// client falls back to the pick-list.
	intakeAnswerRead: {
		capacity: 6,
		kind: "token bucket",
		period: HOUR,
		rate: 12,
	},

	// kindling_ready (docs/paths-v1.md §10) — SEPARATE bucket for the same
	// reason as followUpNudge: generation itself is already capped to one
	// kindling per profile per day (pathsGenerate), so this only needs to
	// survive the day's slot without being silently dropped by an unrelated
	// gentle_return / pattern_nudge / milestone that already spent the shared
	// `notification` bucket.
	kindlingReady: { kind: "fixed window", period: DAY, rate: 1 },

	// The letters check at send (#750): a model call and moderation per try.
	// One letter a day, so this only bounds fixable resends: a sender past it
	// keeps their words and tries again later.
	letterCheck: { kind: "fixed window", period: DAY, rate: 20 },

	// Notification spam prevention — 1 per 24 hours
	notification: { kind: "fixed window", period: DAY, rate: 1 },

	// Telegram outreach (#760): at most three a day across every intent on
	// the channel, so the bot never feels pushy. An acute nudge counts toward
	// it but is never blocked; full → the router tries the next channel.
	outreachTelegram: { kind: "fixed window", period: DAY, rate: 3 },

	// Kindling generation (docs/paths-v1.md §2.2), Plus only. One kindling per
	// profile per day: the first qualifying session of the day generates, every
	// later session that day is a no-ship (logged `rate_limited`). A user gets
	// at most one bundle to tend before the next day brings another.
	// `KINDLING_DEV_UNLIMITED=true` on the dev deployment lifts it (same
	// shape as PREMIUM_DEV_OVERRIDE) so every test session generates.
	pathsGenerate:
		process.env.KINDLING_DEV_UNLIMITED === "true"
			? { kind: "fixed window", period: DAY, rate: 1000 }
			: { kind: "fixed window", period: DAY, rate: 1 },

	// Product feedback (shake-summoned bug/idea tray) — shake submission is
	// easy to spam, so this guard is not optional. 10 per 24h per profile.
	productFeedback: { kind: "fixed window", period: DAY, rate: 10 },

	// Daily quote reply — the action calls an external moderation API before
	// any write lands, so this guards that call directly (not just the DB row).
	quoteReply: { kind: "fixed window", period: DAY, rate: 4 },

	// Reflection Agent consolidation pass — the deep Sonnet tool loop. This is
	// the per-user token budget (doc §3): ~4/day per profile. A global
	// pool-ceiling bucket is a noted hardening TODO.
	reflectionConsolidation: { kind: "fixed window", period: DAY, rate: 4 },

	// Reflection Agent light pass (Cognition Layer Phase 3) — runs ~1/session.
	// Token bucket ~12/hour, capacity 4: a pure runaway guard, generous enough
	// that a normal burst of completions never drops a trajectory refresh.
	reflectionLightPass: {
		capacity: 4,
		kind: "token bucket",
		period: HOUR,
		rate: 12,
	},

	// Reflection reports — 5 per day to prevent abuse
	reportReflection: { kind: "fixed window", period: DAY, rate: 5 },

	// Resonance toggle abuse prevention
	resonanceToggle: {
		capacity: 5,
		kind: "token bucket",
		period: MINUTE,
		rate: 20,
	},
	// Session creation — free tier: 2/hour, burst 2. This is a product gate,
	// not just cost control: Plus widens it 5x via SESSION_INITIATE_LIMITS_PLUS
	// at the call site.
	sessionInitiate: { capacity: 2, kind: "token bucket", period: HOUR, rate: 2 },

	// streak_milestone (#439) — SEPARATE bucket: the action that crosses a
	// milestone is often the one a gentle_return brought back the same day, and
	// the shared bucket would swallow the milestone. Cadence caps it anyway.
	streakMilestone: { kind: "fixed window", period: DAY, rate: 1 },

	// A free user's talk openings (#967): a talk or a "Say more" mints an
	// ElevenLabs token before anything connects, and one that never connects
	// costs no credits, so this is the cost guard. Its own bucket so a talk
	// doesn't spend the 2/hour typed-session taste (sessionInitiate); Plus
	// talks keep spending SESSION_INITIATE_LIMITS_PLUS there, as before.
	talkStart: { capacity: 3, kind: "token bucket", period: HOUR, rate: 6 },

	// The "this link has expired" reply (#766), per chat: enough for a person
	// retrying an old link, not a way around the stranger reply's 24 h limit.
	telegramExpiredLinkReply: {
		capacity: 5,
		kind: "token bucket",
		period: HOUR,
		rate: 5,
	},

	// Telegram link tokens (#766): a person mints one each time they tap "Link
	// Telegram"; ten an hour is far past a real retry loop.
	telegramLinkMint: { kind: "fixed window", period: HOUR, rate: 10 },

	// A linked chat's voice note, sticker or uncaptioned photo gets the "I can
	// only read text" line at most once per 24 h, keyed by chat id.
	telegramMediaOnlyReply: {
		capacity: 1,
		kind: "token bucket",
		period: DAY,
		rate: 1,
	},

	// A chat whose link was revoked gets the "how to link again" reply at most
	// once per 24 h (#767), keyed by chat id.
	telegramRevokedReply: {
		capacity: 1,
		kind: "token bucket",
		period: DAY,
		rate: 1,
	},

	// A chat with no linked account gets the fixed stranger reply at most once
	// per 24 h (#765), keyed by chat id.
	telegramStrangerReply: {
		capacity: 1,
		kind: "token bucket",
		period: DAY,
		rate: 1,
	},

	// Xolacer suggestion (#570) — each call embeds the session via OpenAI. Fired
	// on every close-offer mount and xolacer twig tap; a normal day is a handful.
	// Past it the action falls back to the free ranker rather than failing.
	xolacerSuggestion: {
		capacity: 10,
		kind: "token bucket",
		period: HOUR,
		rate: 30,
	},
});
