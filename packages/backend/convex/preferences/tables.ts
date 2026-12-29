import { defineTable } from "convex/server";
import { v } from "convex/values";
import { dailyQuoteSettingValidator } from "../dailyQuotes/validators";
import {
	chatPreferencesValidator,
	chatPreviewsValidator,
	dataRetentionPreferenceValidator,
	exploreHiddenContinueValidator,
	motionPreferenceValidator,
	profileCardValidator,
	quoteBackgroundValidator,
} from "../lib/validators";
import {
	talkDirectnessValidator,
	talkLookValidator,
	talkPaceValidator,
	talkViewValidator,
	voiceSlugValidator,
} from "../lib/voices";
import { outreachChannelValidator } from "../outreach/validators";

export const preferencesTables = {
	preferences: defineTable({
		avatarId: v.optional(v.string()),

		/** Chat v1 (`chat/settings.ts`). */
		chat: v.optional(chatPreferencesValidator),

		colorTheme: v.optional(v.string()),

		contributeByDefault: v.boolean(),

		country: v.optional(v.string()),

		dataRetentionPreference: dataRetentionPreferenceValidator,

		displayName: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),

		exploreHiddenContinue: v.optional(v.array(exploreHiddenContinueValidator)),
		exploreUsesSessions: v.optional(v.boolean()),

		hiddenProfileCards: v.optional(v.array(profileCardValidator)),

		libraryAudiences: v.optional(v.array(v.string())),

		mirrorTone: v.union(
			v.literal("poetic"),
			v.literal("gentle"),
			v.literal("direct"),
			v.literal("adaptive"),
			v.literal("witnessed")
		),

		motionPreference: v.optional(motionPreferenceValidator),

		notifications: v.object({
			achievement: v.optional(v.boolean()),
			channelOrder: v.optional(v.array(outreachChannelValidator)),
			chat: v.optional(v.boolean()),
			/** How much a chat push says. Absent: the name and the message. */
			chatPreviews: v.optional(chatPreviewsValidator),
			dailyQuote: v.optional(dailyQuoteSettingValidator),
			enabled: v.boolean(),
			gentleReturn: v.boolean(),
			gifts: v.optional(v.boolean()),
			letters: v.optional(v.boolean()),
			milestone: v.boolean(),
			patternNudge: v.boolean(),
			pieces: v.optional(v.boolean()),
			quietWindow: v.optional(
				v.object({
					dontReachAfter: v.number(),
					dontReachBefore: v.number(),
				})
			),
			reach: v.optional(
				v.union(v.literal("warm"), v.literal("direct"), v.literal("quiet"))
			),
			// Streak milestones (#439). DEPRECATED(remove-after: data): no longer
			// read; badge pushes replaced the streak-milestone push (#700), and
			// `achievement` governs those. See DEPRECATIONS.md.
			streakMilestone: v.optional(v.boolean()),
			timezone: v.optional(v.string()),
		}),

		personalMemoryEnabled: v.optional(v.boolean()),
		personalMemoryGeneration: v.optional(v.number()),
		personalMemoryResumedAt: v.optional(v.number()),

		preferredInputType: v.union(v.literal("text"), v.literal("voice")),

		preferredName: v.optional(v.string()),

		quoteBackground: v.optional(quoteBackgroundValidator),

		quotes: v.optional(
			v.object({
				// Whether the user opted into the old on-device daily quote
				// reminders. DEPRECATED(remove-after: app >= the first build that
				// adopts them into `notifications.dailyQuote`, B19): read once, by
				// `dailyQuotes/pushSettings.adoptLegacyReminders`. See DEPRECATIONS.md.
				notificationEnabled: v.boolean(),
				notificationTime: v.optional(v.string()),
				shownQuoteIds: v.array(v.id("quotes")),
				themes: v.array(v.string()),
			})
		),
		// DEPRECATED(remove-after: app >= min-supported-version-that-writes
		// motionPreference): back-compat boolean mirror of motionPreference. Old
		// shipped UIs still read/write this, so the mutation keeps the two fields in
		// sync. Resolver precedence: motionPreference ?? (reducedMotion ? "reduced"
		// : "system"). Delete once no store-published client references it.
		reducedMotion: v.boolean(),

		registerComplaint: v.optional(v.boolean()),

		spaceName: v.optional(v.string()),

		spaceNamePromptDismissed: v.optional(v.boolean()),
		/** Whether Xolace may offer a kit item unasked (#1251); missing is on. */
		suggestFromKits: v.optional(v.boolean()),
		talkDirectness: v.optional(talkDirectnessValidator),
		talkLook: v.optional(talkLookValidator),
		talkNameAsked: v.optional(v.boolean()),
		talkPace: v.optional(talkPaceValidator),
		talkView: v.optional(talkViewValidator),
		talkVoice: v.optional(voiceSlugValidator),

		theme: v.union(v.literal("light"), v.literal("dark"), v.literal("system")),

		voice: v.optional(voiceSlugValidator),
	})
		.index("by_profile", ["emotionalProfileId"])
		.index("by_retention", ["dataRetentionPreference"]),
};
