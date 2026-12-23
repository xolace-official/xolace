import type { PaywallSurface } from "@/features/purchases/use-paywall";
import { creditCount, PLUS_MONTHLY_CREDITS } from "@/lib/credits/credits-buy";
import { PLUS_TALK_MINUTES } from "@/lib/talk/talk-time";

/** Opened from talk: its minutes. */
const TALK_MINUTES_LINE = `Xolace+ gives you ${PLUS_TALK_MINUTES} talk minutes every month, plus everything else.`;
/** Opened from Plus & credits: credits, which pay for more than talk. */
const PLUS_CREDITS_LINE = `Xolace+ gives you ${creditCount(PLUS_MONTHLY_CREDITS)} credits every month for talks and pieces, plus everything else.`;

export type PaywallFeatureId =
	| "insights"
	| "themes"
	| "avatars"
	| "timeline"
	| "mirror_tone"
	| "quotes"
	| "caps"
	| "audio"
	| "talk";

export const PAYWALL_SURFACE_FEATURE: Record<
	PaywallSurface,
	PaywallFeatureId | null
> = {
	bridge_draft: "caps",
	browse: "audio",
	compounding_upsell: "insights",
	daily_quote: "quotes",
	dictation: null,
	insight_teaser: "insights",
	intake: null,
	intake_same_week: null,
	kindling: "audio",
	kindling_line: "audio",
	kit_item: "audio",
	library_audio: "audio",
	mirror_landed: "insights",
	mirror_tone: "mirror_tone",
	mirror_voice: "mirror_tone",
	more_talk_time: "talk",
	piece_short: null,
	plus_credits: "talk",
	premium_avatar: "avatars",
	premium_theme: "themes",
	profile_insight: "insights",
	profile_row: null,
	rate_limit: "caps",
	reach_telegram: null,
	session_close: "insights",
	settings_row: null,
	steadiness_numbers: "insights",
	talk_door: "talk",
	telegram_cap: "caps",
	timeline_extended: "timeline",
	week_intensity: "insights",
	widget: null,
};

export const PAYWALL_SURFACE_LINE: Partial<Record<PaywallSurface, string>> = {
	compounding_upsell:
		"Xolace+ shows you the pattern: how far it's moved from your usual, and since when.",
	dictation:
		"Xolace+ writes down what you say more sharply, then leaves it for you to edit.",
	kit_item:
		"The steps in this kit are yours either way. The track itself plays with Xolace+.",
	more_talk_time: TALK_MINUTES_LINE,
	piece_short:
		"Xolace+ gives you more credits every month, for pieces and talks, plus everything else.",
	plus_credits: PLUS_CREDITS_LINE,
	reach_telegram:
		"Xolace+ brings your check-ins to Telegram, where you can answer with a tap or write back.",
	steadiness_numbers:
		"Your steadiness is already counted. Xolace+ shows you the numbers.",
	talk_door: TALK_MINUTES_LINE,
	telegram_cap:
		"Xolace+ gives you more replies on Telegram each day, so you can keep writing back.",
	widget:
		"Xolace+ puts your week on your home screen: the days you showed up, at a glance.",
};
