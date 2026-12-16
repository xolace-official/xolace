import { v } from "convex/values";
import { dailyQuoteSettingValidator } from "../dailyQuotes/validators";
import { outreachChannelValidator } from "../outreach/validators";
import {
	FOLLOW_UP_DECISION_SOURCES,
	FOLLOW_UP_REASON_CODES,
} from "./followUpCadence";
import { ERROR_CODES } from "./shared";
import { DOMAINS } from "./understandingVocab";
import {
	talkDirectnessValidator,
	talkLookValidator,
	talkPaceValidator,
	talkViewValidator,
	voiceSlugValidator,
} from "./voices";

/** One of the 8 scored domains (CONTEXT.md). */
/** The client platform a row came from. */
/** How a person asked Xolace to sound (`notifications.reach`). */
export const reachValidator = v.union(
	v.literal("warm"),
	v.literal("direct"),
	v.literal("quiet")
);

export const platformValidator = v.union(
	v.literal("ios"),
	v.literal("android"),
	v.literal("web")
);

export const domainValidator = v.union(...DOMAINS.map((d) => v.literal(d)));

export const sessionErrorCodeValidator = v.union(
	v.literal(ERROR_CODES.safeguardRejected),
	v.literal(ERROR_CODES.reflectionRateLimited)
);

export const resourceValidator = v.object({
	description: v.optional(v.string()),
	label: v.string(),
	// Lower number = shown first. Xolace contact is always 1.
	priority: v.number(),
	// Distinguishes origin for rendering priority and future feature flags
	source: v.union(
		v.literal("crisis_line"), // External 24/7 crisis hotline
		v.literal("xolace_support"), // First-party Xolace contact
		v.literal("text_support"), // SMS/WhatsApp support service
		v.literal("local_service"), // Local NGO / government service
		v.literal("online_resource") // Web resource / directory
	),
	// How the value is opened: phone → tel:, url → browser, email → mailto:, text → display only
	type: v.union(
		v.literal("phone"),
		v.literal("url"),
		v.literal("text"),
		v.literal("email")
	),
	value: v.string(),
});

export const sessionStateValidator = v.union(
	v.literal("initiated"),
	v.literal("input_received"),
	v.literal("processing"),
	v.literal("mirror_delivered"),
	v.literal("confirmed"),
	v.literal("path_selected"),
	v.literal("path_in_progress"),
	v.literal("completed"),
	v.literal("abandoned"),
	v.literal("error")
);

export const entryTypeValidator = v.union(
	v.literal("open_prompt"),
	v.literal("guided_entry"),
	v.literal("body_scan"),
	v.literal("word_cloud"),
	v.literal("voice"),
	v.literal("talk")
);

export const confirmationStateValidator = v.union(
	v.literal("confirmed"),
	v.literal("refined"),
	v.literal("gave_up"),
	v.literal("abandoned")
);

export const timeOfDayValidator = v.union(
	v.literal("early_morning"),
	v.literal("morning"),
	v.literal("afternoon"),
	v.literal("evening"),
	v.literal("late_night")
);

export const pathChosenValidator = v.union(
	v.literal("solo"),
	v.literal("peers"),
	v.literal("exit")
);

export const mirrorToneValidator = v.union(
	v.literal("poetic"),
	v.literal("gentle"),
	v.literal("direct"),
	v.literal("adaptive"),
	v.literal("witnessed")
);

/**
 * Tri-state motion preference, resolved against the OS reduce-motion flag at
 * read time:
 *   "system"  — follow the phone's reduce-motion setting (default)
 *   "reduced" — force reduced motion, ignore the OS
 *   "full"    — force full motion, ignore the OS
 * Mirrors the light/dark/system shape of `theme`. See `use-effective-reduced-motion`.
 */
export const motionPreferenceValidator = v.union(
	v.literal("system"),
	v.literal("reduced"),
	v.literal("full")
);

export const safeguardLevelValidator = v.union(
	v.literal("none"),
	v.literal("gentle"),
	v.literal("elevated"),
	v.literal("crisis")
);

// Kindling trigger (docs/paths-v1.md §1). Graded from the classifier;
// forced to "none" server-side whenever safeguard escalates (crisis/elevated)
// regardless of what the model said.
export const supportNeedValidator = v.union(
	v.literal("none"),
	v.literal("light"),
	v.literal("active")
);

// Which rubric line the classifier applied to requiresFollowUp (internal,
// never shown). lib/followUpCadence.ts has the codes and what each means.
export const followUpReasonCodeValidator = v.union(
	...FOLLOW_UP_REASON_CODES.map((c) => v.literal(c))
);

// What decided a session's follow-up at close (internal, never shown).
export const followUpDecisionSourceValidator = v.union(
	...FOLLOW_UP_DECISION_SOURCES.map((s) => v.literal(s))
);

export const triggerTypeValidator = v.union(
	v.literal("explicit_crisis_language"),
	v.literal("implicit_risk_language"),
	v.literal("pattern_escalation"),
	v.literal("crisis_keywords"),
	v.literal("user_requested")
);

/** A live talk's peak (#599), `TalkPeak` in ai/safeguard.ts. */
export const talkPeakValidator = v.object({
	fromHistory: v.optional(v.boolean()),
	level: v.union(v.literal("elevated"), v.literal("crisis")),
	triggerConfidence: v.number(),
	triggerEvidence: v.string(),
	triggerType: triggerTypeValidator,
});

// What the after-talk check found (#606): a provider or model name in a
// companion line (`seq`, `match`), or a crisis talk without the fixed line verbatim.
export const talkIssueValidator = v.object({
	kind: v.union(v.literal("provider_name"), v.literal("crisis_line")),
	match: v.optional(v.string()),
	seq: v.optional(v.number()),
});

/** Where an escalation was raised (#772). */
export const escalationSourceValidator = v.union(
	v.literal("session"),
	v.literal("telegram"),
	// The check at send found the letter's writer may be at risk (#750). No
	// sessionId, and never the letter's words.
	v.literal("letter"),
	// A piece's words read as a crisis at generate (#999): no piece was made.
	// No sessionId, and never the words.
	v.literal("piece"),
	// A gift's name or note read as a crisis before payment (#1026): it
	// wasn't signed. No sessionId, and never the words.
	v.literal("gift")
);

export const actionTakenValidator = v.union(
	v.literal("resources_shown"),
	v.literal("warm_handoff_offered"),
	v.literal("crisis_line_presented"),
	v.literal("session_redirected")
);

export const consentTypeValidator = v.union(
	v.literal("reflection_pool_contribution"),
	v.literal("nudge_delivery"),
	v.literal("pattern_analysis"),
	v.literal("anonymized_research"),
	v.literal("voice_processing"),
	v.literal("therapy_summary_sharing"),
	v.literal("telegram_outreach")
);

export const userFeedbackValidator = v.union(
	v.literal("not_quite"),
	v.literal("say_more")
);

export const postSessionMoodValidator = v.union(
	v.literal("lighter"),
	v.literal("same"),
	v.literal("heavier"),
	v.literal("unsure")
);

// Premium insight teasers a user can join the waitlist for. Mirrors the
// client-side TeaserFeature union (src/features/profile/hooks/use-insight-waitlist.ts).
export const insightFeatureValidator = v.union(
	v.literal("intensity_history"),
	v.literal("words_language")
);

// ===========================================================
// INTAKE (post-signup segmentation questionnaire, T3 / #234)
// ===========================================================

/**
 * Questionnaire revision stamped onto every `intake_responses` row. A
 * capture-time stamp, NOT a re-prompt gate — bumping it never re-interrogates
 * anyone (T3, issue #234). Server-owned: the client never sends a version, but
 * it does read this one to stamp the `intake_version` person property (T7).
 * It lives here, beside the answers, so the client can read it without
 * importing a server module.
 */
export const INTAKE_VERSION = 1;

/**
 * Stamp for an intake completed through the one-answer flow (intake v2,
 * #704): only what the first answer could tell, the rest asked later by the
 * feature that needs it. Same rules as {@link INTAKE_VERSION}.
 */
export const INTAKE_V2_VERSION = 2;

// ===========================================================
// KINDLING — audio_tracks (#328, spec docs/paths-v1.md §3.2)
// ===========================================================

/**
 * Music-family licence terms. `attributionText` is stored verbatim (not
 * derived from the other fields at read time) so the credit shown to users
 * can never drift from what was captured at curation.
 */
export const licenceValidator = v.object({
	acquiredAt: v.number(),
	artist: v.string(),
	attributionRequired: v.boolean(),
	attributionText: v.string(),
	licenceName: v.string(),
	licenceProofStorageId: v.optional(v.id("_storage")),
	licenceRef: v.optional(v.string()),
	licenceUrl: v.string(),
	source: v.string(),
	sourceUrl: v.string(),
});

/**
 * A track's measured loudness (EBU R128, scripts/kindling/measure-loudness.ts),
 * so a player can even out volume between tracks. It belongs to the audio:
 * new audio drops it until it is measured again.
 */
export const trackLoudnessValidator = v.object({
	/** Integrated loudness, LUFS. */
	lufs: v.number(),
	/** True peak, dBTP. */
	truePeak: v.number(),
});

/**
 * A track's waveform for the player's scrubber: `PEAK_BARS` (60) numbers, 0–1,
 * one per equal slice of the audio, measured on the server
 * (`audio/measurePeaks.ts`; the maths in `audio/peaks.ts`). Like loudness it
 * belongs to the audio: new audio drops it until it is measured again. The
 * length and range are checked where it's written (`audio/trackPeaks.ts`).
 */
export const trackPeaksValidator = v.array(v.number());

/**
 * Music-family: what a listening review heard in the track
 * (scripts/kindling/describe-music.ts), kept for features to come: filters,
 * a mood map, safer sleep picks. Reviews from before the facts were asked
 * for carry only `heard`, `vocals` and `energy`.
 */
export const trackSoundValidator = v.object({
	/** Other music topic slugs it also serves (`overthinking`), the model's suggestion. */
	alsoFits: v.optional(v.array(v.string())),
	arc: v.optional(
		v.union(
			v.literal("steady"),
			v.literal("builds"),
			v.literal("swells_and_settles"),
			v.literal("fades_out"),
			v.literal("varied")
		)
	),
	beat: v.optional(
		v.union(
			v.literal("none"),
			v.literal("soft"),
			v.literal("steady"),
			v.literal("driving")
		)
	),
	/** 1 still to 5 intense. */
	energy: v.number(),
	/** Two or three sentences on what it sounds like. */
	heard: v.string(),
	instruments: v.optional(v.array(v.string())),
	/** A sudden loud hit or startling moment somewhere in it. */
	jolts: v.optional(v.boolean()),
	/** Language and theme in a few words, or "none". */
	lyrics: v.optional(v.string()),
	natureSounds: v.optional(v.array(v.string())),
	/** 1 dark or heavy to 5 bright. */
	valence: v.optional(v.number()),
	vocals: v.union(
		v.literal("none"),
		v.literal("wordless"),
		v.literal("lyrics")
	),
});

//
// The answer columns of `intake_responses`, shared by the schema and by the
// `intake.complete` mutation args so the two can never drift.
//
// Q1 (username) is absent on purpose — it writes `preferences.displayName`.
// "prefer_not_to_say" is a real value, never an absent field; Q5 and Q7 omit
// it because they have a native neutral option.
export const intakeAnswerValidators = {
	acquisitionSource: v.union(
		v.literal("friend_family"),
		v.literal("professional"),
		v.literal("short_form_video"),
		v.literal("social"),
		v.literal("ad"),
		v.literal("store_search"),
		v.literal("editorial"),
		v.literal("other")
	),
	/**
	 * @deprecated Nothing reads it. Age is a date of birth asked at the gate
	 * that needs it (`api.age.declarations.declare`, #716).
	 */
	// DEPRECATED(remove-after: app >= first version without the v1 intake,
	// #704): v1 binaries still send it to `intake.complete`, so the arg and the
	// `intake_responses` column stay until then.
	ageBracket: v.union(
		v.literal("under_18"),
		v.literal("18_24"),
		v.literal("25_34"),
		v.literal("35_44"),
		v.literal("45_plus"),
		v.literal("prefer_not_to_say")
	),
	// Q6 multi-select, max 3 — capped in the mutation.
	copingStyle: v.array(
		v.union(
			v.literal("dont_know_how"),
			v.literal("calming_creative"),
			v.literal("distract"),
			v.literal("let_it_out"),
			v.literal("lean_on_people"),
			v.literal("outside_things"),
			v.literal("prefer_not_to_say")
		)
	),
	disclosureStyle: v.union(
		v.literal("all_at_once"),
		v.literal("bit_at_a_time"),
		v.literal("keep_it_brief"),
		v.literal("depends")
	),
	emotionAwareness: v.union(
		v.literal("know_and_can_say"),
		v.literal("know_but_no_words"),
		v.literal("something_off_unclear"),
		v.literal("numb_or_cant_tell"),
		v.literal("prefer_not_to_say")
	),
	intent: v.union(
		v.literal("understand_feelings"),
		v.literal("get_through_hard_moment"),
		v.literal("feel_less_alone"),
		v.literal("make_it_regular"),
		v.literal("just_looking"),
		v.literal("prefer_not_to_say")
	),
	// Series branch (Q10/Q11) — optional ONLY because the branch may not have
	// fired. Absent = acquisitionSource !== "short_form_video". Never
	// "declined".
	seriesSeen: v.optional(
		v.union(
			v.literal("loved_it"),
			v.literal("it_was_okay"),
			v.literal("not_for_me"),
			v.literal("not_seen")
		)
	),
	seriesWantInApp: v.optional(v.boolean()),
	supportFrequency: v.union(
		v.literal("occasionally"),
		v.literal("frequently"),
		v.literal("every_day"),
		v.literal("not_sure")
	),
	// Q3 multi-select, max 3 — capped in the mutation; a validator can't
	// express a length bound. Order carries no meaning.
	weighingOn: v.array(
		v.union(
			v.literal("work"),
			v.literal("relationships"),
			v.literal("family"),
			v.literal("identity"),
			v.literal("health"),
			v.literal("money"),
			v.literal("purpose"),
			v.literal("a_loss"),
			v.literal("big_change"),
			v.literal("cant_name_yet"),
			v.literal("prefer_not_to_say")
		)
	),
};

/**
 * The same answer columns as stored on an `intake_responses` row, every one
 * optional: a v2 intake saves only what the first answer told us, and the
 * deferred questions fill the rest later, if ever (#715). A widening of
 * {@link intakeAnswerValidators}, so every v1 row still validates. Absent
 * means "not asked yet" (or, for the series pair, "the branch never fired"),
 * never "declined".
 */
export const intakeRowAnswerValidators = v
	.object(intakeAnswerValidators)
	.partial().fields;

// --- Xolacer chat (#344) ---

/** Which seat of a conversation a profile holds. */
export const conversationRoleValidator = v.union(
	v.literal("user"),
	v.literal("xolacer")
);

/** The non-crisis verdict categories the post-delivery lane flags for review. */
export const chatModerationCategoryValidator = v.union(
	v.literal("harassment"),
	v.literal("spam"),
	v.literal("contact")
);

/** `preferences.dataRetentionPreference`: how long sessions are kept. */
export const dataRetentionPreferenceValidator = v.union(
	v.literal("indefinite"),
	v.literal("6_months"),
	v.literal("1_year")
);

// The redesign's preferences (B7). Each closed set is a literal union so
// clients get typed values. Only ever add a literal: the schema validates
// every stored row against it, so dropping one would fail the push while a
// row still holds it, and the backend deploys before the client that sends a
// new value, so a widened union is always live first. Clients should skip a
// value they don't know (a newer build may have written it).

/** A You card someone can take off their profile (Settings › Appearance › Profile).
 * Production's ids, so the device-local choice carries over unchanged. */
export const profileCardValidator = v.union(
	v.literal("calendar"),
	v.literal("rank"),
	v.literal("week")
);

/**
 * The background behind the daily quote: a key in the `quote_backgrounds`
 * catalogue (B18). Widened from B7's fixed list of ten so backgrounds can be
 * added, retired or moved between free and Xolace+ without a release; every
 * key that list accepted is still a string, so the change is additive.
 */
export const quoteBackgroundValidator = v.string();

/** A background is a photo (`still`) or a hosted video loop (`loop`). */
export const quoteBackgroundKindValidator = v.union(
	v.literal("still"),
	v.literal("loop")
);

/** The words' colour over it: `dark` on the light Poster, `light` over the scrim. */
export const quoteBackgroundInkValidator = v.union(
	v.literal("light"),
	v.literal("dark")
);

/** One hosted file of a loop, with the SHA-256 the upload script compares. */
export const quoteBackgroundFileValidator = v.object({
	sha256: v.string(),
	storageId: v.id("_storage"),
});

/**
 * Explore's time of day (B6, `explore.md` §7), the same four phases as
 * Today's clock (`useTodayPhase`): dawn 4–9, day 9–17, evening 17–22, late
 * 22–4. Also what an `audio_tracks.bestAt` tag holds.
 */
export const explorePhaseValidator = v.union(
	v.literal("dawn"),
	v.literal("day"),
	v.literal("evening"),
	v.literal("late")
);

/** A card on Explore's "Pick up where you left off": a track (an episode
 * included) or a Lantern entry. */
export const exploreContinueItemValidator = v.union(
	v.object({ id: v.id("audio_tracks"), kind: v.literal("track") }),
	v.object({ id: v.id("library_entries"), kind: v.literal("entry") })
);

/** A Continue card taken off with "Remove from here", and when. */
export const exploreHiddenContinueValidator = v.object({
	hiddenAt: v.number(),
	item: exploreContinueItemValidator,
});

// Full `preferences` document shape, mirroring schema.ts's `preferences` table.
// Shared by preferences.ts and users.ts so the two return validators can never drift.
export const preferencesDocValidator = v.object({
	_creationTime: v.number(),
	_id: v.id("preferences"),
	avatarId: v.optional(v.string()),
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
	mirrorTone: mirrorToneValidator,
	motionPreference: v.optional(motionPreferenceValidator),
	notifications: v.object({
		achievement: v.optional(v.boolean()),
		channelOrder: v.optional(v.array(outreachChannelValidator)),
		chat: v.optional(v.boolean()),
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
		reach: v.optional(reachValidator),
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
			notificationEnabled: v.boolean(),
			notificationTime: v.optional(v.string()),
			shownQuoteIds: v.array(v.id("quotes")),
			themes: v.array(v.string()),
		})
	),
	reducedMotion: v.boolean(),
	registerComplaint: v.optional(v.boolean()),
	spaceName: v.optional(v.string()),
	spaceNamePromptDismissed: v.optional(v.boolean()),
	talkDirectness: v.optional(talkDirectnessValidator),
	talkLook: v.optional(talkLookValidator),
	talkNameAsked: v.optional(v.boolean()),
	talkPace: v.optional(talkPaceValidator),
	talkView: v.optional(talkViewValidator),
	talkVoice: v.optional(voiceSlugValidator),
	theme: v.union(v.literal("light"), v.literal("dark"), v.literal("system")),
	voice: v.optional(voiceSlugValidator),
});

// activity_log.actionType (#426). One list: schema, manual entry and the
// history query all read it.
export const activityActionTypeValidator = v.union(
	v.literal("reflect"),
	v.literal("vent"),
	v.literal("library"),
	v.literal("sit_with_this"),
	v.literal("daily_mood"),
	v.literal("quotes"),
	v.literal("listen")
);
