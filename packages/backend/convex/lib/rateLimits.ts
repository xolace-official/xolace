import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";

const DAY = 24 * HOUR;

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

export const BRIDGE_CALLS_PER_DRAFT = 2;
export const BRIDGE_DRAFTS_FREE = 1;
export const BRIDGE_DRAFTS_PLUS = 5;

export const BRIDGE_DRAFT_LIMITS_PLUS = {
	kind: "fixed window",
	period: DAY,
	rate: BRIDGE_DRAFTS_PLUS * BRIDGE_CALLS_PER_DRAFT,
} as const;

export const rateLimiter = new RateLimiter(components.rateLimiter, {
	achievement: { capacity: 1, kind: "token bucket", period: DAY, rate: 1 },

	aiMirrorRequest: { capacity: 2, kind: "token bucket", period: HOUR, rate: 8 },

	bridgeDraft: {
		kind: "fixed window",
		period: DAY,
		rate: BRIDGE_DRAFTS_FREE * BRIDGE_CALLS_PER_DRAFT,
	},

	/** What one phone's push code asks for (`chat/pushRoutes.ts`). A reply counts as a send too. */
	chatPushPreview: { kind: "token bucket", period: MINUTE, rate: 120 },
	chatPushReply: { kind: "token bucket", period: MINUTE, rate: 20 },
	/** And how one it already sent got on. */
	chatPushReplyAgain: { kind: "token bucket", period: MINUTE, rate: 60 },

	/** One person's reactions, in all their conversations together. */
	chatReact: { kind: "token bucket", period: MINUTE, rate: 60 },

	/** One person's reports of others, but for those who say someone isn't safe. */
	chatReport: { kind: "fixed window", period: HOUR, rate: 10 },

	/** Emails to staff about reports of one person, of each kind (`chat/moderation/alert.ts`). */
	chatReportAlert: { capacity: 1, kind: "token bucket", period: HOUR, rate: 1 },

	/** One person's messages, in all their conversations together. */
	chatSend: { capacity: 20, kind: "token bucket", period: MINUTE, rate: 60 },
	/**
	 * One person's in one conversation. Never one limit for both: a refusal would tell one of
	 * them how much the other sent, blocked messages too (ADR 0017).
	 */
	chatSendInConversation: { kind: "token bucket", period: MINUTE, rate: 20 },

	/** One person's worries about others' safety. Past it they are kept with no evidence. */
	chatWorry: { kind: "fixed window", period: HOUR, rate: 10 },

	concernReport: { kind: "fixed window", period: DAY, rate: 2 },

	creditPackClaim: {
		capacity: 5,
		kind: "token bucket",
		period: HOUR,
		rate: 20,
	},

	dailyQuote: { capacity: 1, kind: "token bucket", period: 20 * HOUR, rate: 1 },

	dataWipe: { kind: "fixed window", period: 7 * DAY, rate: 1 },

	domainUnlock: { capacity: 1, kind: "token bucket", period: 7 * DAY, rate: 1 },

	eventCheckIn: { kind: "fixed window", period: DAY, rate: 1 },

	followUpAcute: { kind: "fixed window", period: DAY, rate: 3 },

	followUpNudge: { kind: "fixed window", period: DAY, rate: 1 },

	generalFeedback: { kind: "fixed window", period: DAY, rate: 5 },

	giftClaim: { capacity: 10, kind: "token bucket", period: HOUR, rate: 10 },

	giftLookup: { capacity: 300, kind: "token bucket", period: HOUR, rate: 1000 },

	giftLookupVisitor: {
		capacity: 10,
		kind: "token bucket",
		period: HOUR,
		rate: 20,
	},

	giftPurchaseRecord: {
		capacity: 5,
		kind: "token bucket",
		period: HOUR,
		rate: 20,
	},

	giftSignatureCheck: {
		capacity: 10,
		kind: "token bucket",
		period: HOUR,
		rate: 20,
	},

	intakeAnswerRead: {
		capacity: 6,
		kind: "token bucket",
		period: HOUR,
		rate: 12,
	},

	kindlingReady: { kind: "fixed window", period: DAY, rate: 1 },

	/** Full crisis checks of a kit's "for when…" line (#1239); past it, crisis phrases only. */
	kitCareCheck: { kind: "fixed window", period: DAY, rate: 30 },

	/** AI drafts of a support kit (#1238); past it a draft comes without Xolace's words. */
	kitDraft: { kind: "fixed window", period: DAY, rate: 10 },

	/** Kits one person makes in a day (`kits/make.ts`, `save`). */
	kitMake: { kind: "fixed window", period: DAY, rate: 20 },

	/** Reports of kits from the app (#1247), one person's. */
	kitReport: { kind: "fixed window", period: DAY, rate: 20 },

	/** The same from the web, by visitor and from everyone. */
	kitReportVisitor: {
		capacity: 5,
		kind: "token bucket",
		period: HOUR,
		rate: 5,
	},
	kitReportWeb: { capacity: 60, kind: "token bucket", period: HOUR, rate: 120 },

	/** Checks of a kit's words before its link goes out (#1240); past it, no link they'd need one for. */
	kitShareCheck: { kind: "fixed window", period: DAY, rate: 20 },

	/** Readings of a kit's wording as its maker opens the shelf consent (#1244); past it, submitting reads it. */
	kitShelfWording: { kind: "fixed window", period: DAY, rate: 20 },

	/** Searches for a kit item to offer after a mirror (#1251); past it none is offered. */
	kitSoloFit: { kind: "fixed window", period: DAY, rate: 20 },

	/** Kits sent for review (#1244), ones taken back too; each also spends a `kitShareCheck`. */
	kitSubmit: { kind: "fixed window", period: DAY, rate: 10 },

	/** Versions one maker saves in a day, over all their kits (`saveVersion`). */
	kitVersion: { kind: "fixed window", period: DAY, rate: 60 },

	letterCheck: { kind: "fixed window", period: DAY, rate: 20 },

	notification: { kind: "fixed window", period: DAY, rate: 1 },

	outreachTelegram: { kind: "fixed window", period: DAY, rate: 3 },

	pathsGenerate:
		process.env.KINDLING_DEV_UNLIMITED === "true"
			? { kind: "fixed window", period: DAY, rate: 1000 }
			: { kind: "fixed window", period: DAY, rate: 1 },

	productFeedback: { kind: "fixed window", period: DAY, rate: 10 },

	quoteReply: { kind: "fixed window", period: DAY, rate: 4 },

	reflectionConsolidation: { kind: "fixed window", period: DAY, rate: 4 },

	reflectionLightPass: {
		capacity: 4,
		kind: "token bucket",
		period: HOUR,
		rate: 12,
	},

	reportReflection: { kind: "fixed window", period: DAY, rate: 5 },

	resonanceToggle: {
		capacity: 5,
		kind: "token bucket",
		period: MINUTE,
		rate: 20,
	},
	sessionInitiate: { capacity: 2, kind: "token bucket", period: HOUR, rate: 2 },

	streakMilestone: { kind: "fixed window", period: DAY, rate: 1 },

	talkStart: { capacity: 3, kind: "token bucket", period: HOUR, rate: 6 },

	telegramExpiredLinkReply: {
		capacity: 5,
		kind: "token bucket",
		period: HOUR,
		rate: 5,
	},

	telegramLinkMint: { kind: "fixed window", period: HOUR, rate: 10 },

	telegramMediaOnlyReply: {
		capacity: 1,
		kind: "token bucket",
		period: DAY,
		rate: 1,
	},

	telegramRevokedReply: {
		capacity: 1,
		kind: "token bucket",
		period: DAY,
		rate: 1,
	},

	telegramStrangerReply: {
		capacity: 1,
		kind: "token bucket",
		period: DAY,
		rate: 1,
	},

	xolacerSuggestion: {
		capacity: 10,
		kind: "token bucket",
		period: HOUR,
		rate: 30,
	},
});
