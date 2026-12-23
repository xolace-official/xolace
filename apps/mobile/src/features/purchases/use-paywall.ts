import type { Id } from "@xolace/backend/convex/_generated/dataModel";
import { router } from "expo-router";
import { create } from "zustand";

export type PaywallSurface =
	| "insight_teaser"
	| "week_intensity"
	// The Settings Plus card, until it opened "Plus & credits" (#970); kept for its events.
	| "settings_row"
	| "profile_row"
	| "premium_theme"
	| "premium_avatar"
	| "timeline_extended"
	| "mirror_tone"
	| "mirror_voice"
	| "daily_quote"
	| "bridge_draft"
	// The hourly reflection/mirror cap. See reflect ErrorState.
	| "rate_limit"
	// The three proactive moments (#220 §5), distinct from the reactive surfaces above.
	| "session_close"
	| "mirror_landed"
	| "profile_insight"
	// The first intake's paywall, session 0 (#266). Retired with it in S18; kept for its events.
	| "intake"
	// Intake's Xolace+ step, now the first look (S18; first "Same week, two ways", #713).
	// Not a route: it sells in place.
	| "intake_same_week"
	// A free user's tap on a Browse track row (#340, §9.4). The slug rides on browse_paywall_*.
	| "browse"
	// Kindling's Xolace+ upsell: session-end's free-user line (docs/paths-v1.md §12, #337;
	// a fixed slot, not one of the five ranked moments: no cooldown, every qualifying
	// session) and Today's kindling card with none (S16, "See how"). The spec keeps both on
	// this one placement, so paywall_opened doesn't tell them apart.
	| "kindling"
	// The quiet line on a free user's kindling on Today (#1337), apart from the two above.
	| "kindling_line"
	// The Lantern reader's audio dock at the end of the 30s preview (#411).
	| "library_audio"
	// The insights screen's free-only "Unlock numbers" pill (#517, copy #513).
	| "steadiness_numbers"
	// A free user's compounding upsell (#524): Insights and session end.
	| "compounding_upsell"
	// A free user's first mic tap after Plus dictation shipped (#559). Once per device.
	| "dictation"
	// A free person's tap on Reflect home's talk door (#594). Talk is credits since #967;
	// kept for its events.
	| "talk_door"
	// The "More talk time" sheet's Xolace+ offer, for a free user out of credits (#967).
	| "more_talk_time"
	// The same sheet's Xolace+ offer, opened from a piece short of credits (#1002).
	| "piece_short"
	// The Telegram card on "Reach me on…" when Telegram needs Xolace+ (#776).
	| "reach_telegram"
	// Get Xolace+ on Telegram's reply-cap line, through the bot's app link (#771).
	| "telegram_cap"
	// A free user's tap on the large widget's locked week (#957), through its
	// `upgrade?surface=widget&from=widget` link.
	| "widget"
	// "Plus & credits"' Get Xolace+ row (#970).
	| "plus_credits"
	// A free user's tap on a kit item's track (#1234): the browse sheet, with a line
	// saying the kit's steps are theirs either way.
	| "kit_item";

interface PaywallState {
	close: () => void;
	open: (
		surface: PaywallSurface,
		params?: { sessionId?: Id<"sessions"> }
	) => void;
}

export const usePaywall = create<PaywallState>(() => ({
	close: () =>
		router.canGoBack() ? router.back() : router.replace("/(protected)"),
	open: (surface, params) =>
		router.push({ params: { surface, ...params }, pathname: "/upgrade" }),
}));
