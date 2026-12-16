import { vWorkflowId } from "@convex-dev/workflow";
import { vWorkIdValidator } from "@convex-dev/workpool";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { dailyQuoteSettingValidator } from "./dailyQuotes/validators";
import {
	anchorAnswerValidator,
	anchorKindValidator,
	eventAskedValidator,
} from "./followUps/anchors";
import { giftOfferMomentValidator } from "./gifts/offerSeasons";
import {
	bandValidator,
	lateRiskValidator,
	letterAimValidator,
	letterStatusValidator,
	optInValidator,
	poolValidator,
	reportReasonValidator,
	senderSeenValidator,
} from "./letters/validators";
import { specialtyValidator } from "./lib/specialties";
import {
	activityActionTypeValidator,
	chatModerationCategoryValidator,
	conversationRoleValidator,
	dataRetentionPreferenceValidator,
	domainValidator,
	escalationSourceValidator,
	exploreHiddenContinueValidator,
	explorePhaseValidator,
	followUpDecisionSourceValidator,
	followUpReasonCodeValidator,
	insightFeatureValidator,
	intakeRowAnswerValidators,
	licenceValidator,
	motionPreferenceValidator,
	platformValidator,
	profileCardValidator,
	quoteBackgroundFileValidator,
	quoteBackgroundInkValidator,
	quoteBackgroundKindValidator,
	quoteBackgroundValidator,
	resourceValidator,
	safeguardLevelValidator,
	sessionErrorCodeValidator,
	supportNeedValidator,
	talkIssueValidator,
	talkPeakValidator,
	trackLoudnessValidator,
	trackPeaksValidator,
	trackSoundValidator,
	triggerTypeValidator,
} from "./lib/validators";
import {
	talkDirectnessValidator,
	talkLookValidator,
	talkPaceValidator,
	talkViewValidator,
	voiceSlugValidator,
} from "./lib/voices";
import { memoryCostFeatureValidator } from "./memory/costPrices";
import {
	memoryItemEventValidator,
	memoryItemMomentValidator,
	memoryItemOriginValidator,
	memoryItemSourceValidator,
	memoryItemStatusValidator,
	memoryItemToolValidator,
	memoryItemTypeValidator,
} from "./memory/itemValidators";
import { profileLineValidator } from "./memory/profileValidators";
import { creditedAnswerValidator } from "./memory/toolOutcomes";
import {
	channelErrorKindValidator,
	channelPlanValidator,
	deliveryStatusValidator,
	emailChannelStatusValidator,
	followUpTierValidator,
	identityStatusValidator,
	inboundStatusValidator,
	linkSourceValidator,
	outreachChannelValidator,
	outreachContentValidator,
	outreachIntentValidator,
	outreachMomentValidator,
	outreachOutcomeValidator,
	outreachProvenanceValidator,
	outreachVariantsValidator,
	pendingBurstValidator,
	replyCountValidator,
	revokedReasonValidator,
	suppressedReasonValidator,
} from "./outreach/validators";
import {
	pieceFailureValidator,
	pieceOriginValidator,
	pieceRefusalKindValidator,
	pieceRefusalValidator,
	pieceSectionsValidator,
	songMetadataValidator,
	wordTimestampValidator,
} from "./pieces/validators";
import { milestoneDetailValidator } from "./streaks/milestones";

// =============================================================
// XOLACE BETA
// =============================================================
//
// This schema merges two design philosophies:
// - Privacy-first structural separation (auth identity decoupled
//   from emotional identity — a breach of one reveals nothing
//   about the other)
//
// Design principles:
// 1. The users ↔ emotional_profiles mapping is the most
//    sensitive record in the system. Treat it accordingly.
// 2. Session turns are first-class entities.
// 3. Emotional metadata lives separately from sessions so
//    it can be re-classified when models improve.
// 6. Consent is append-only. Never mutate, always audit.
// =============================================================

export default defineSchema({
	// One row per (profile, local day, action type), with a repeat `count`.
	// Weight is derived from `actionType` at read time (see
	// convex/lib/activityLog.ts ACTION_WEIGHTS) — never stored, so re-weighting
	// an action type doesn't require a backfill. `dayKey` is computed once, at
	// write time, from whichever IANA timezone was active then (see
	// recordActivity) — never recomputed later from a raw timestamp.
	activity_log: defineTable({
		actionType: activityActionTypeValidator,
		count: v.number(),
		createdAt: v.number(),
		// Local calendar day, "YYYY-MM-DD", computed once at write time.
		dayKey: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
		updatedAt: v.number(),
	}).index("by_emotionalProfileId_and_dayKey_and_actionType", [
		"emotionalProfileId",
		"dayKey",
		"actionType",
	]),

	// ===========================================================
	// ADMIN AUDIT LOG (#775)
	// ===========================================================
	//
	// One row each time an admin looks at a user's private records: which
	// admin, whose records, when. Clerk ids, not profile ids, so a row says
	// who it was about after the account is gone. Append-only.
	//
	admin_audit_log: defineTable({
		action: v.union(
			v.literal("outreach_viewed"),
			v.literal("letter_viewed"),
			// The admin memory view (#1085): one user's memory looked at.
			v.literal("memory_viewed"),
			// The memory backfill (#1086): a run planned (a row per user named,
			// or one with no target for everyone active), started, paused or
			// resumed by an admin.
			v.literal("memory_backfill_planned"),
			v.literal("memory_backfill_started"),
			v.literal("memory_backfill_paused"),
			v.literal("memory_backfill_resumed")
		),
		adminClerkUserId: v.string(),
		at: v.number(),
		// memory_backfill_*: the run.
		backfillId: v.optional(v.id("memory_backfills")),
		// letter_viewed: the review whose letter was read (letters spec §9).
		letterReviewId: v.optional(v.id("letter_reviews")),
		// Whose outreach, memory or words were looked at. Absent for a letter whose
		// sender has since deleted their account.
		targetClerkUserId: v.optional(v.string()),
	})
		.index("by_target", ["targetClerkUserId", "at"])
		.index("by_admin", ["adminClerkUserId", "at"])
		// letter_viewed rows go after a year (letters spec §10).
		.index("by_action_at", ["action", "at"])
		// A sender's deletion clears their id from letter_viewed rows.
		.index("by_action_target", ["action", "targetClerkUserId"]),

	// ===========================================================
	// AGE DECLARATIONS (#716)
	// ===========================================================
	//
	// What each user said about their age, what we asked, and when: the record
	// that shows a user declared their age before a gated feature unlocked.
	// Append-only, like consent_records: rows are never edited.
	//
	// On the identity side (keyed on `users`, not `emotional_profiles`) on
	// purpose. A full date of birth next to emotional answers makes the
	// pseudonymous side easier to re-identify, and it is an eligibility
	// record, not content: account deletion purges it, a data wipe keeps it,
	// so a wipe never lets someone restate their age past a gate.
	//
	age_declarations: defineTable({
		appVersion: v.optional(v.string()),
		// A calendar date, "YYYY-MM-DD", with no timezone.
		dateOfBirth: v.string(),
		declaredAt: v.number(),
		platform: platformValidator,
		// The wording version shown, like consent_records.consentLanguageVersion.
		promptVersion: v.string(),
		source: v.literal("self"),
		// Which gate asked.
		surface: v.union(v.literal("xolacer_chat"), v.literal("letters")),
		userId: v.id("users"),
	}).index("by_user_declared", ["userId", "declaredAt"]),

	// ===========================================================
	// MINIMUM APP VERSIONS (required update)
	// ===========================================================
	//
	// Staff's minimum supported version per store, one row a platform at
	// most. An app below it shows "Update to continue" and nothing else
	// (`appVersion/minimum.ts`). `minimum` is null once staff clear it, so the
	// row still says who cleared it and when; no row means none was ever set.
	//
	app_version_minimums: defineTable({
		minimum: v.union(v.string(), v.null()),
		platform: v.union(v.literal("ios"), v.literal("android")),
		updatedAt: v.number(),
		// The admin's Clerk user id, from their token.
		updatedBy: v.string(),
	}).index("by_platform", ["platform"]),

	// ===========================================================
	// KINDLING CATALOGUE — audio_tracks (#328)
	// ===========================================================
	//
	// One table, two families (`support` / `music`); an episode is a support
	// row with `series` set — no third family arm. Cascade-exempt by
	// construction: no sessionId/profileId, so sessionCascade.test.ts's schema
	// walk never sees it — these rows are shared across every user and must
	// survive session cascade, data wipe, and account deletion.
	//
	// Blobs (`key`, `thumbKey`) live in Cloudflare R2 via @convex-dev/r2
	// (docs/paths-v1.md §3.2, map decision — issue #321); everything else
	// stays on Convex. See docs/paths-v1.md §3 for the full spec.
	//
	audio_tracks: defineTable({
		active: v.boolean(), // retire (licence lapse) without deleting
		// Explore's "For the hour" (B6): the times of day this track suits. Set
		// by the ingest manifest or `browse/forHour:setBestAt`; no admin screen.
		// Untagged tracks only fill the shelf when too few are tagged.
		bestAt: v.optional(v.array(explorePhaseValidator)),
		durationSec: v.number(),
		// Admin edits (admin v1 step 6): the staff member's Clerk subject on the
		// latest admin write, and when. A file import replaces the row and drops
		// editedBy, so its presence means "last changed in the admin".
		editedBy: v.optional(v.string()),
		episodeNumber: v.optional(v.number()),
		family: v.union(v.literal("support"), v.literal("music")),
		featured: v.optional(v.boolean()), // hand-picked Browse hero; set from the Convex dashboard
		key: v.string(), // R2 object key, e.g. `${family}/${slug}/<uuid>.mp3`

		// music-family
		licence: v.optional(licenceValidator), // required at write for family="music"
		loudness: v.optional(trackLoudnessValidator), // of the audio at `sha256`; for evening out volume

		// support-family
		narrators: v.optional(v.array(v.string())), // display strings: ["Sage"], ["Sage","Ash"]
		newUntil: v.optional(v.number()), // ms epoch; in the Browse "New" shelf while > now
		// Both families: the player's waveform, 60 numbers 0–1, of the audio at
		// `sha256` (lib/validators.ts trackPeaksValidator, audio/measurePeaks.ts).
		peaks: v.optional(trackPeaksValidator),
		retiredAt: v.optional(v.number()), // set when taken down after being live; tells Retired from Draft
		safetyReviewedAt: v.optional(v.number()),

		// Browse search (#550): lowercase title, topic, tags, narrators, series
		// title (+ raw source tags for music), written by upsertTrack
		// (library/searchText.ts trackSearchTextOf).
		searchText: v.optional(v.string()),
		// music-family: a second music_topic_* it also lists under in Browse
		// (owner's call after listening; the primary `topic` still leads).
		secondaryTopic: v.optional(v.string()),

		// episode (support-family with a series) — Track 1 "The Spectrum" / Track 2
		series: v.optional(v.string()), // series slug
		seriesTitle: v.optional(v.string()), // denormalised for browse tiles
		sha256: v.string(), // audio re-ingest idempotency
		slug: v.string(), // stable id: binding + idempotent re-ingest
		// music-family: what a listening review heard (lib/validators.ts trackSoundValidator)
		sound: v.optional(trackSoundValidator),
		sourceTags: v.array(v.string()), // raw, unedited source tags (e.g. Pixabay), preserved losslessly
		tags: v.array(v.string()), // curated: shared emotion/theme vocab, binder-scored, both families
		thumbhash: v.optional(v.string()), // base64 ThumbHash of the thumb, the blurred placeholder while it loads
		thumbKey: v.string(), // R2 key, content-addressed: `thumb/${thumbSha256}.webp`
		thumbSha256: v.string(), // thumbnail idempotency, independent of audio
		tier: v.optional(v.number()), // acuity 1-4; tier >= 3 requires safetyReviewedAt
		title: v.string(),
		topic: v.string(), // the audio_topic_* / music_topic_* catalog entry
		transcript: v.optional(v.string()), // what the track says; its meaning-index text (#572)
		updatedAt: v.optional(v.number()), // last write by the admin or an import
		whatItsFor: v.optional(v.string()), // one curated line; embedded with title + tags (#572)
	})
		.index("by_slug", ["slug"])
		.index("by_family_and_topic", ["family", "topic"])
		.index("by_family_and_secondaryTopic", ["family", "secondaryTopic"])
		.index("by_family_and_active", ["family", "active"]) // Browse per-family list (#339)
		// Browse hub (browse/hub.ts): the New pool's top-up, newest first. Not
		// redundant with the two below: they order by their second field.
		.index("by_active", ["active"])
		// Browse hub: the New pool's fresh tracks, latest window first.
		.index("by_active_and_newUntil", ["active", "newUntil"])
		// Browse hub hero: the hand-picked track.
		.index("by_active_and_featured", ["active", "featured"])
		// Explore's "Five minutes or less" (B6): short active tracks of a family.
		.index("by_family_and_active_and_durationSec", [
			"family",
			"active",
			"durationSec",
		])
		.index("by_thumbKey", ["thumbKey"])
		.searchIndex("search_searchText", {
			filterFields: ["active", "family"],
			searchField: "searchText",
		}),

	// ===========================================================
	// 19. AVATARS (curated default-avatar catalog)
	// ===========================================================
	//
	// Team-curated avatar catalog — NOT user uploads. Images live in
	// Convex file storage; we upload them via the dashboard and seed a
	// row per avatar with `seedAvatar` (internal). The user's selected
	// avatar key is stored on `preferences.avatarId`; this table maps
	// that key to a renderable image.
	//
	// `storageId` is the canonical handle; `url` is denormalized at seed
	// time (Convex storage URLs are stable, not expiring) so the client
	// reads a plain row with no per-request getUrl() resolution. Because
	// the URL embeds the deployment domain, the catalog is seeded
	// per-environment (dev URLs differ from prod).
	//
	// `tier` is a forward seam for Xolace+ premium avatars; all launch
	// avatars are "free". Exactly one row should have isDefault: true —
	// it's the fallback shown when a user has no avatarId set.
	//
	avatars: defineTable({
		// Exactly one true → the default avatar (fallback when unset).
		isDefault: v.boolean(),
		// Stable id stored in preferences.avatarId (e.g. "ember", "tide").
		key: v.string(),
		// Display caption + accessibility label (e.g. "Ember").
		label: v.string(),
		// Sort order within a tier.
		order: v.number(),
		// Source of truth for the image file.
		storageId: v.id("_storage"),
		tier: v.union(v.literal("free"), v.literal("premium")),
		// Denormalized renderable URL, resolved from storageId at seed time.
		url: v.string(),
	})
		.index("by_key", ["key"])
		.index("by_tier_order", ["tier", "order"]),

	// One image per badge artKey (#687, #690), filled per deployment by
	// scripts/badges/upload.ts through convex/achievements/art.ts, since storage
	// ids differ per deployment. Several achievements can share one artKey.
	badge_art: defineTable({
		artKey: v.string(),
		// SHA-256 of the uploaded WebP: a re-run skips an image that hasn't changed.
		sha256: v.string(),
		storageId: v.id("_storage"),
		// Base64 ThumbHash (keeps the cut-out's transparency), the placeholder while it loads.
		thumbhash: v.string(),
		updatedAt: v.number(),
	}).index("by_artKey", ["artKey"]),

	// ===========================================================
	// OUTREACH CHANNELS (#760, #763)
	// ===========================================================
	//
	// A chat a user linked on a channel (Telegram first). One row per
	// (channel, externalId): a relink reactivates it. Push has no row here.
	// Written by the link lifecycle; read by the outreach router.
	//
	channel_identities: defineTable({
		awaitingReflection: v.optional(
			v.object({ cardId: v.id("follow_up_cards"), until: v.number() })
		),
		channel: outreachChannelValidator,
		country: v.optional(v.string()),
		// Shown only to the user; never to PostHog or admin.
		displayHandle: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		// A string: Telegram ids are 64-bit.
		externalId: v.string(),
		// When a data wipe or account deletion last cleared this chat's history
		// (#773): a reply begun before it may not send or keep anything.
		historyClearedAt: v.optional(v.number()),
		// The latest crisis text from this chat (#772): an AI reply begun before
		// it isn't sent. The account's 72 h hold reads the profile's own time.
		lastCrisisAt: v.optional(v.number()),
		lastInboundAt: v.optional(v.number()),
		linkedAt: v.number(),
		// Texts screened on arrival and waiting out a burst for one reply
		// (#771). Gone within seconds, and dropped when the link ends.
		pendingBurst: v.optional(pendingBurstValidator),
		// The last few messages each way, for the next AI reply's context
		// (#770). Kept 24 h at most, and dropped when the link ends.
		recentTurns: v.optional(
			v.array(
				v.object({
					at: v.number(),
					role: v.union(v.literal("person"), v.literal("xolace")),
					text: v.string(),
				})
			)
		),
		// AI replies used on the user's local day, against the plan's cap (#771).
		replyCount: v.optional(replyCountValidator),
		revokedAt: v.optional(v.number()),
		revokedReason: v.optional(revokedReasonValidator),
		// Texts still being screened (#771): a burst waits for them, until
		// `until` at the latest, so a slow check can't split it.
		screening: v.optional(v.object({ count: v.number(), until: v.number() })),
		// The bot's messages to this chat in the last 48 h, the window Telegram
		// lets a bot delete them in: account deletion and a data wipe delete
		// them (#773). Older entries drop off as new ones are added.
		sentMessages: v.optional(
			v.array(v.object({ at: v.number(), id: v.string() }))
		),
		status: identityStatusValidator,
		telegramUserId: v.optional(v.string()),
		tokenIdentifier: v.string(),
		// Reserved for WhatsApp's 24 h window.
		windowExpiresAt: v.optional(v.number()),
	})
		.index("by_channel_external", ["channel", "externalId"])
		.index("by_profile_channel", ["emotionalProfileId", "channel"])
		.index("by_profile_channel_status", [
			"emotionalProfileId",
			"channel",
			"status",
		])
		.index("by_status_revokedAt", ["status", "revokedAt"]),

	// A minted link token. Only the SHA-256 is stored; 15-minute TTL, one use.
	channel_link_tokens: defineTable({
		channel: outreachChannelValidator,
		consentLanguageVersion: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		expiresAt: v.number(),
		regionCode: v.optional(v.string()),
		/** Where in the app the link was started (#774). */
		source: v.optional(linkSourceValidator),
		tokenHash: v.string(),
		usedAt: v.optional(v.number()),
	})
		.index("by_hash", ["tokenHash"])
		.index("by_profile_channel", ["emotionalProfileId", "channel"]),

	// The bot's messages to a chat under the account it just moved from, so
	// that account's deletion or wipe still deletes them, and the new
	// account's doesn't (#773). Dropped 48 h after the move, when Telegram
	// no longer lets a bot delete any of them.
	channel_moved_messages: defineTable({
		channel: outreachChannelValidator,
		emotionalProfileId: v.id("emotional_profiles"),
		externalId: v.string(),
		movedAt: v.number(),
		sentMessages: v.array(v.object({ at: v.number(), id: v.string() })),
	}).index("by_profile_channel", ["emotionalProfileId", "channel"]),

	// ===========================================================
	// CHAT MODERATION VERDICTS (#344)
	// ===========================================================
	//
	// One row per Xolacer DM the post-delivery lane classified. Category and
	// confidence, never the message text — useful to the maintainer without
	// becoming a transcript store. Never read by Understanding or Memory.
	// `by_messageId` is the idempotency key: a redelivered webhook finds its
	// row and neither spends a second model call nor sends a second card.
	//
	chat_moderation_events: defineTable({
		categories: v.array(chatModerationCategoryValidator),
		confidence: v.number(),
		conversationId: v.id("xolacer_conversations"),
		createdAt: v.number(),
		level: safeguardLevelValidator,
		modelVersion: v.string(),
		senderRole: conversationRoleValidator,
		streamMessageId: v.string(),
	})
		.index("by_conversation", ["conversationId"])
		.index("by_messageId", ["streamMessageId"]),

	// ===========================================================
	// CLERK USER DELETIONS
	// ===========================================================
	//
	// Accounts purged here whose Clerk user isn't confirmed gone yet. Written in
	// the transaction that deletes the `users` row, which leaves this as the only
	// record of who to delete; removed once Clerk confirms (jobs/clerkUserDeletion.ts).
	// `claimedAt` is set while a Clerk request is out, and `users.getOrCreate`
	// makes no account for that identity until it lapses.
	//
	clerk_user_deletions: defineTable({
		claimedAt: v.optional(v.number()),
		lastAttemptAt: v.number(),
		tokenIdentifier: v.string(),
	})
		.index("by_last_attempt", ["lastAttemptAt"])
		.index("by_token", ["tokenIdentifier"]),

	// ===========================================================
	// WEEKLY COHORT COUNTS
	// ===========================================================
	//
	// One row per completed calendar week: how many DISTINCT campers carried
	// each of the 13 classifier emotions that week. Written once by the Monday
	// cron (jobs/cohortCounts.ts), read O(1) by the Discovery cohort card.
	//
	// Materialized rather than counted live because Convex has no `.count()` and
	// the existing TableAggregate can't group by a dynamic value — see ADR 0004.
	//
	cohort_weekly_counts: defineTable({
		computedAt: v.number(),
		// emotion → distinct camper count. Absent key means zero.
		counts: v.record(v.string(), v.number()),
		// Exclusive end — the following Monday 00:00 UTC.
		weekEnd: v.number(),
		// Monday 00:00 UTC of the week counted. Also the row's identity.
		weekStart: v.number(),
	})
		// "the most recent week we have" — and the cron's own idempotency lookup.
		.index("by_weekStart", ["weekStart"]),

	// One run of a domain compounding (ADR 0020, CONTEXT.md "Stretch"). Stored,
	// never replayed: written by compounding/stretches.evaluateCompounding when
	// a reading lands. At most one open row (no endedAt) per profile + domain.
	// Retention drops closed rows past the cutoff, never open ones; wipe and
	// account deletion drop all.
	compounding_stretches: defineTable({
		// The baseline held while the stretch runs, for at most 90 days.
		anchorBaseline: v.number(),
		domain: domainValidator,
		emotionalProfileId: v.id("emotional_profiles"),
		// Absent while open. A quiet stretch's end (last reading + 30 days) is
		// written by the next evaluation; readers derive it until then.
		endedAt: v.optional(v.number()),
		// Events no reading records (#492, #496): once set, spent for the stretch.
		followUpStartedAt: v.optional(v.number()),
		startedAt: v.number(),
		upsellShownAt: v.optional(v.number()),
	})
		.index("by_emotionalProfileId_and_domain_and_startedAt", [
			"emotionalProfileId",
			"domain",
			"startedAt",
		])
		.index("by_emotionalProfileId_and_endedAt", [
			"emotionalProfileId",
			"endedAt",
		]),

	// ===========================================================
	// 16. CONSENT RECORDS
	// ===========================================================
	//
	// Granular, auditable consent tracking.
	//
	// APPEND-ONLY. Never mutate a consent record.
	// Granting creates a record. Revoking creates a new record.
	// The full chain of grants and revocations is preserved
	// for legal audit.
	//
	// GDPR and similar regulations require proof of:
	// - When consent was given
	// - What version of consent language was shown
	// - When consent was withdrawn
	//
	// Boolean flags can't prove any of this.
	// This table can.
	//
	consent_records: defineTable({
		// Version of the consent language shown to the user.
		// If the wording changes, existing consents may need
		// re-confirmation.
		consentLanguageVersion: v.string(),

		// What was consented to.
		consentType: v.union(
			v.literal("reflection_pool_contribution"),
			v.literal("nudge_delivery"),
			v.literal("pattern_analysis"),
			v.literal("anonymized_research"),
			v.literal("voice_processing"), // Phase 2
			v.literal("therapy_summary_sharing"), // Phase 3
			v.literal("telegram_outreach"), // Linking Telegram (#760)
			v.literal("letters_receive") // Receiving letters (#748)
		),

		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),

		// When this action occurred.
		grantedAt: v.optional(v.number()),
		revokedAt: v.optional(v.number()),

		// Current status from this action.
		status: v.union(v.literal("granted"), v.literal("revoked")),
	})
		// Check current consent status for a specific type.
		.index("by_profile_type", [
			"emotionalProfileId",
			"consentType",
			"createdAt",
		]),

	// ===========================================================
	// CONVERSATION RATINGS
	// ===========================================================
	//
	// One row per conversation, written only by the person who asked to
	// talk (a xolacer never rates the people who come to them). Editable
	// — re-rating patches this row and adjusts the xolacer's counters by
	// the delta, so the aggregate can't be inflated by rating twice.
	//
	// Only ratable once real messages were exchanged, which makes a
	// drive-by rating from a never-answered request impossible.
	//
	conversation_ratings: defineTable({
		conversationId: v.id("xolacer_conversations"),
		createdAt: v.number(),
		raterProfileId: v.id("emotional_profiles"),
		// 1–5, integer. Validated server-side, never trusted from the client.
		rating: v.number(),
		updatedAt: v.number(),
		xolacerProfileId: v.id("emotional_profiles"),
	})
		// One rating per conversation — also the "have I already rated?" lookup.
		.index("by_conversation", ["conversationId"])
		// Account deletion sweeps a rater's rows.
		.index("by_rater", ["raterProfileId"])
		// Account deletion sweeps the rows a xolacer received.
		.index("by_xolacer", ["xolacerProfileId"]),

	// Purchased credits Xolace staff granted as goodwill (#971), one row per
	// grant, written before the ledger grant (`goodwill:<this row's id>`):
	// the audit of who gave whom how many credits, and why. Staff's own text
	// in `reason`, never the user's. Kept after account deletion like the
	// ledger it explains (ids and amounts, plus the staff reason).
	credit_goodwill_grants: defineTable({
		// The granting admin's Clerk user id, from their token.
		adminClerkUserId: v.string(),
		createdAt: v.number(),
		credits: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		// Trimmed, never empty.
		reason: v.string(),
		// The admin form's id for one submit: a second submit of it grants nothing.
		requestId: v.string(),
	})
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_requestId", ["requestId"]),

	// An open fixed-price hold of credits for a spend that isn't talk (#996):
	// a piece. Held whole, then completed or released whole; gone after either.
	// Talk's holds stay in `talk_charges`. The ledger itself lives in the
	// credits component (convex/credits/credits.ts).
	credit_holds: defineTable({
		// The allotted credits' charge. Absent when the hold took only
		// purchased credits.
		chargeId: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		// What it was held for: names its ledger keys and reason.
		kind: v.literal("piece"),
		// The purchased credits' charge and how much of `reserved` it holds:
		// allotted credits go first. Absent on holds within the allotted credits.
		purchasedChargeId: v.optional(v.string()),
		purchasedReserved: v.optional(v.number()),
		reserved: v.number(), // credits, both buckets together
		startedAt: v.number(),
		// The one use of `kind` it's for (a piece's id): one hold each.
		subject: v.string(),
	})
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_kind_and_subject", ["kind", "subject"])
		// The stuck-piece sweep (#998): a kind's holds still open past a deadline.
		.index("by_kind_and_startedAt", ["kind", "startedAt"]),

	// RevenueCat pack webhook events already handled (#968), by RevenueCat's
	// event id, which its retries reuse: a redelivery is acknowledged without
	// asking RevenueCat again. Only pack purchases are recorded.
	credit_pack_events: defineTable({
		eventId: v.string(),
		outcome: v.union(
			v.literal("granted"),
			v.literal("already_granted"),
			v.literal("not_grantable")
		),
		receivedAt: v.number(),
	}).index("by_eventId", ["eventId"]),

	// A credit pack's purchased credits, granted once per store transaction
	// (#968), from RevenueCat's pack webhook or the app's claim right after a
	// purchase, both verified against RevenueCat's REST API. Kept so a refund
	// can find the grant by its transaction (#969), and so the transaction is
	// never granted again, even after the account is deleted (then without
	// its owner). Ids and amounts only.
	credit_pack_grants: defineTable({
		credits: v.number(),
		// Who it was granted to; absent once their account was deleted.
		emotionalProfileId: v.optional(v.id("emotional_profiles")),
		// The webhook event that granted it; absent when the claim did.
		eventId: v.optional(v.string()),
		grantedAt: v.number(),
		productId: v.string(),
		source: v.union(v.literal("webhook"), v.literal("claim")),
		// The store's transaction id, as RevenueCat's REST API names it
		// (`store_purchase_identifier`) and its webhook (`transaction_id`).
		transactionId: v.string(),
	})
		.index("by_transactionId", ["transactionId"])
		.index("by_emotionalProfileId", ["emotionalProfileId"]),

	// A credit pack the store refunded (#969), one row per store transaction,
	// from RevenueCat's pack webhook (a CANCELLATION for a refund). Its grant
	// stays in credit_pack_grants, so `credits.packs.bought` never goes down.
	// A refund seen before any grant is kept too, so the transaction is never
	// granted later; so is one whose account was deleted, without its owner.
	// Ids and amounts only; admin (#971) reads it.
	credit_pack_refunds: defineTable({
		// Whose purchased credits it takes back: who the pack was granted
		// to, or who claimed a credit gift (#1030), not its giver. Absent
		// when nothing was granted (or the gift wasn't claimed), or once
		// their account was deleted.
		emotionalProfileId: v.optional(v.id("emotional_profiles")),
		eventId: v.string(),
		// The credit gift refunded (#1030); absent for a pack, or a gift's
		// transaction refunded before the gift was recorded. Its giver's
		// flag counts it through `gifts.refundedAt`, not this row.
		giftId: v.optional(v.id("gifts")),
		// Still to take back: the shortfall that talks in progress at the
		// refund held, taken from what they give back when they settle. Absent
		// or 0 when nothing is owed.
		owed: v.optional(v.number()),
		productId: v.string(),
		refundedAt: v.number(),
		// The credits the grant or claimed gift brought: what the refund
		// asked back. 0 without a grant, or for a gift not claimed.
		requested: v.number(),
		// What was actually taken back so far: the purchased credits available
		// at the refund, plus what holds open then have given back since, up
		// to `requested`.
		takenBack: v.number(),
		transactionId: v.string(),
	})
		.index("by_transactionId", ["transactionId"])
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_emotionalProfileId_and_giftId", ["emotionalProfileId", "giftId"])
		.index("by_emotionalProfileId_owed", ["emotionalProfileId", "owed"]),

	// The daily quote push's schedule and backoff (B19), one row per profile
	// while `preferences.notifications.dailyQuote.enabled`. The setting is the
	// truth; this is kept in step with it by `updateNotificationPrefs`, so the
	// sweep reads due rows by index instead of scanning preferences. No text:
	// ids and times only.
	daily_quote_pushes: defineTable({
		// When the sweep next looks at this profile: the start of the next local
		// slot hour, or a retry a few minutes on while today's quote is made.
		dueAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		// Sends in a row that reached the person and whose quote they didn't
		// open by the next slot. 5 → every other day; 10 → paused. Opening a
		// quote sets it back to 0.
		ignored: v.number(),
		// The last send still to be settled as opened or ignored.
		lastOutreachId: v.optional(v.id("outreach")),
		lastQuoteId: v.optional(v.id("daily_quotes")),
		// When the last quote went to the person, for every other day.
		lastSentAt: v.optional(v.number()),
	})
		.index("by_profile", ["emotionalProfileId"])
		.index("by_due", ["dueAt"]),

	// ===========================================================
	// 14. DAILY QUOTES
	// ===========================================================
	//
	// Daily log of quotes assigned to each user.
	// One curated + optionally one session-derived per user per day.
	// The client shows ONE quote: session-derived if available,
	// curated otherwise (Design Decision D2).
	//
	daily_quotes: defineTable({
		createdAt: v.number(),

		// UTC ISO date string "YYYY-MM-DD". Always UTC (Ghana = UTC+0).
		date: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),

		// true for session-derived (personalized) quotes, gated to Xolace+ via
		// hasPremium() in dailyQuotes.getToday. Always false for curated quotes.
		isPremium: v.boolean(),

		// The quote background (a `quote_backgrounds` key) the user had on when
		// they kept this quote, so Words you kept shows each card as it was kept
		// (S11). Set by `save`, cleared by `unsave`. A key the catalogue no longer
		// lists is drawn as Poster by the app.
		keptBackground: v.optional(v.string()),

		// When the user first opened this quote (B19): the app's `markOpened`,
		// a reaction, a save or a reply, or a tap on the daily quote push.
		// Undefined on rows from before it. The daily quote push skips a day whose
		// quote is already open, and counts an unopened one toward its backoff.
		openedAt: v.optional(v.number()),

		// User reaction. Null until the user reacts.
		// DEPRECATED(remove-after: app >= 1.10.0): the "not_today" literal only —
		// #303 ships no control for it, so no client writes it any more. Narrowing
		// the union NOW makes an old binary's react({reaction:"not_today"}) fail
		// argument validation: the button breaks visibly, it does not degrade. The
		// 9 existing rows stay; the toggle renders off and the first tap overwrites.
		reaction: v.optional(
			v.union(v.literal("resonates"), v.literal("not_today"))
		),
		repliedAt: v.optional(v.number()),

		// What the user wrote back to this quote. One per quote, editable, capped
		// at REPLY_MAX_LENGTH (dailyQuotes.ts). Fields on the row, not a join
		// table — the `savedAt` precedent, and it makes wipe/account-deletion
		// parity free: both loops already delete daily_quotes rows wholesale.
		//
		// This is raw user text on the quote path. It reaches tomorrow's quote
		// prompt bounded and guarded (#314) — see
		// docs/adr/0006-replies-cross-the-quote-metadata-boundary.md.
		reply: v.optional(v.string()),

		// `moderateInput` on send, and nothing else: no evaluateSafeguard, no
		// escalation_events row, because nothing was mirrored and there is no
		// verdict to record. Written on every send, flagged or not, so a reader
		// can tell "checked and clean" from "never checked". A flagged reply is
		// still stored, is excluded from the quote prompt, and is answered with
		// crisis resources in place of the "Kept safe" confirmation.
		// `unavailable: true` means moderation never actually ran (API down or no
		// key) — `flagged: false` there is an absence of a verdict, not a clean
		// one, so the reply is excluded from the quote prompt like a flagged one.
		replyModeration: v.optional(
			v.object({
				categories: v.array(v.string()),
				checkedAt: v.number(),
				flagged: v.boolean(),
				unavailable: v.optional(v.boolean()),
			})
		),

		// When the user kept this quote. Undefined = not saved. Independent of
		// `reaction`: save means "I want this back" and populates the archive,
		// resonate means "this landed" and populates nothing (#311).
		//
		// RETENTION: nothing prunes daily_quotes today. Any future
		// jobs/dataRetention.ts pass over this table MUST skip rows with
		// `savedAt` set — a kept quote is the user's archive, not a cached daily.
		savedAt: v.optional(v.number()),

		// Which sessions were used as context (session-derived only).
		sessionContextIds: v.optional(v.array(v.id("sessions"))),

		// The quote text.
		text: v.string(),

		// Plate above the quote on the poster. Permanently optional (#310): a
		// rejected title stores as undefined rather than costing the user the quote.
		title: v.optional(v.string()),

		// "session" = generated from emotional context. "curated" = library pick.
		type: v.union(v.literal("session"), v.literal("curated")),
	})
		// Primary client query: "what are today's quotes for this user?"
		.index("by_profile_date", ["emotionalProfileId", "date"])

		// Cron idempotency: "has this user already got a quote today?"
		.index("by_profile_date_type", ["emotionalProfileId", "date", "type"])

		// The archive: saved quotes, newest first. Unsaved rows carry an
		// undefined `savedAt`, which sorts out of any numeric range — that is
		// what keeps them out of the paginated list, with no filter pass.
		.index("by_profile_saved", ["emotionalProfileId", "savedAt"]),

	// Whether email can reach a person (#916): set by Resend's bounce and
	// complaint events (outreach/email/events.ts), read by the router. At
	// most one row per profile; none means linked. Never holds an address.
	email_channel_states: defineTable({
		changedAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		status: emailChannelStatusValidator,
	})
		.index("by_profile", ["emotionalProfileId"])
		.index("by_status", ["status"]),

	// ===========================================================
	// 6. EMOTIONAL METADATA
	// ===========================================================
	//
	// The AI's structured interpretation of a session.
	// Stored as its own entity so it can be:
	// - Queried independently (pattern analysis)
	// - Re-versioned when classifiers improve
	// - Aggregated without touching session content
	//
	// One metadata record per session. 1:1 relationship.
	//
	emotional_metadata: defineTable({
		// The classifier's own requiresFollowUp, before escalation or gave_up
		// joined it on the session. A re-classification only raises it.
		aiRequiresFollowUp: v.optional(v.boolean()),
		// Which classifier version produced this interpretation.
		// Enables re-classification when models improve —
		// create a new metadata record with the new version,
		// compare against the old one.
		classifierVersion: v.string(),

		// --- Timestamps ---
		createdAt: v.number(),

		// Denormalized for faster pattern queries.
		// Avoids joining through sessions to get to the profile.
		emotionalProfileId: v.id("emotional_profiles"),

		// Phase 4, Loop #3 — memory relevance feedback. The running salience
		// weight (0.2–1) for THIS session AS an episodic memory, and the source
		// of truth mirrored into the RAG vector's native `importance`. When a
		// LATER session's mirror lands with this one in its episodicMatchKeys,
		// this weight is bumped; when that mirror is given up on, it decays.
		// Undefined = never adjusted = the default weight of 1. Stored here
		// (not just in the vector) because @convex-dev/rag has no in-place
		// importance setter — every change re-embeds, so we need a cheap,
		// transactional source of truth that survives re-ingestion.
		episodicImportance: v.optional(v.number()),

		// RAG keys (= sessionIds) of the episodic memories that informed this
		// mirror. Required by the Phase 4 relevance loop (confirmed mirrors
		// bump these memories' importance; "not quite" decays them).
		episodicMatchKeys: v.optional(v.array(v.string())),

		// The best calibrated recall score (#1077, memory/recallRank.ts), 0 to
		// 1, the same meaning whatever the query: what readers tell connected
		// from distant by (ai/routing.ts memoryConnected). Absent as above, and
		// on rows written before it, which fall back to episodicTopScore.
		episodicScore: v.optional(v.number()),

		// Highest episodic search score that informed this mirror, exactly as
		// returned by @convex-dev/rag (never recomputed or normalised). Absent =
		// no search ran (cold start) or nothing retrieved — never coalesce it to
		// zero, which would put a false spike into the calibration distribution.
		// Read-time input to claim strength; stored as a number, not a verdict,
		// so EPISODIC_CONNECT_FLOOR stays retroactively tunable without a backfill.
		episodicTopScore: v.optional(v.number()),

		// --- Follow-Up ---
		// Brief internal sentence explaining why the classifier flagged this
		// session for a follow-up. Never shown to the user — debugging + prompt
		// tuning only. Co-located here with all other classifier output.
		// null/undefined when the classifier did not request a follow-up.
		followUpReason: v.optional(v.string()),
		// The rubric line the classifier applied, yes or no (lib/followUpCadence.ts).
		// Filled for every classification since it was added; absent on older
		// rows. Same internal-only rule as followUpReason.
		followUpReasonCode: v.optional(followUpReasonCodeValidator),

		// More nuanced label within the broad category.
		// "frustration" under "anger", "grief" under "sadness",
		// "overwhelm" under "anxiety".
		// Optional — only populated when confidence is sufficient.
		granularLabel: v.optional(v.string()),

		// primaryEmotionConfidence from the FIRST classification of this session.
		// Stamped by the refinement mutation only when absent, so its presence is
		// itself the record that this session was refined (§5.3) — the row holds
		// the final read, and this is the only trace of where that read started.
		initialConfidence: v.optional(v.number()),

		// --- Dimensions ---

		// 1-10. How intense is this feeling?
		intensity: v.number(),
		// Which memory profile version (#1083) was in its context instead
		// (#1086): the semantic profile stops moving once they have one.
		memoryProfileVersion: v.optional(v.number()),
		// One sentence on why the classifier said no. Kept apart from
		// followUpReason so the check-in card writer never sees a "no" reason.
		noFollowUpReason: v.optional(v.string()),

		// --- Emotion Classification ---

		// Broad primary emotion.
		// Using strings, not enums — vocabulary grows with the product.
		// Examples: "anger", "sadness", "anxiety", "joy", "confusion", "numbness"
		primaryEmotion: v.string(),

		// 0.0-1.0. How confident the classifier is.
		// Below 0.6 = treat as ambiguous (the ambiguity itself
		// is meaningful data for REFLECT).
		primaryEmotionConfidence: v.number(),

		// Which semantic profile version was in the articulator's context.
		// Enables "confirmation rate dropped after profile v14" attribution
		// and reconstructing exactly what the system believed at this moment.
		// Unset once the user has a memory profile: see memoryProfileVersion.
		profileVersion: v.optional(v.number()),

		// If this record was re-processed by an updated classifier.
		reclassifiedAt: v.optional(v.number()),

		// --- Safety ---
		riskFlag: v.boolean(),

		// --- Understanding (Cognition Layer Phase 2) ---
		//
		// This table IS the per-session Understanding object: everything the
		// system concluded about one moment, produced exactly once by the
		// pipeline, then effectively frozen. Read only via
		// understanding.getUnderstanding — no feature may call an LLM to
		// re-derive what these fields already know.

		// Full safeguard verdict at mirror time (rule-code, never model).
		// Previously scattered across sessions/escalation_events; recorded
		// here so the Understanding is complete in one row.
		safeguardLevel: v.optional(safeguardLevelValidator),
		safeguardTrigger: v.optional(triggerTypeValidator),

		// Secondary emotion, if present.
		// "angry but underneath that, scared"
		secondaryEmotion: v.optional(v.string()),
		sessionId: v.id("sessions"),

		// 1-10. How specific vs vague is the expression?
		// 1 = "I feel bad". 10 = "I'm furious at my mother
		// for making my graduation about her boyfriend."
		specificity: v.number(),

		// --- Session-suggested xolacer ---
		// What a peer listener would be offered for at session end, decided once
		// by the pipeline (see lib/xolacerSuggestion.ts) and absent when no
		// suggestion applies. The *only* stored artifact of the feature: the
		// person is chosen live at read time, so no session→xolacer link is ever
		// written. Doubles as the cooldown record — its presence is what says a
		// suggestion happened, which is why no timestamp field exists.
		suggestedSpecialty: v.optional(specialtyValidator),

		// Kindling trigger (docs/paths-v1.md §1). Graded by the classifier on
		// the same call — never a second model call (Constitution Rule).
		// Optional for rollout: absent (pre-bump rows) reads as "none" at every
		// consumer, no backfill. Forced to "none" server-side whenever
		// safeguard escalates (crisis/elevated), regardless of prompt output.
		supportNeed: v.optional(supportNeedValidator),

		// --- Temporal Orientation ---
		// Whether the expression is about past, present, or future.
		// Null if unclear.
		temporalContext: v.optional(
			v.union(
				v.literal("past_focused"),
				v.literal("present_focused"),
				v.literal("future_focused")
			)
		),

		// --- Contextual Tags ---

		// Life domain tags inferred from content.
		// Examples: "work", "relationships", "family", "identity",
		//           "health", "finances", "purpose", "self-worth"
		thematicTags: v.array(v.string()),

		// The user's own emotional words preserved as tags.
		// "stuck", "glass wall", "drowning", "invisible".
		// Powers the REFLECT insight: "You keep coming back
		// to the word 'trapped.'"
		// Extracted by the classifier from the raw input.
		// 2-5 key words/phrases per session.
		userLanguageTags: v.array(v.string()),
	})
		// Pattern queries: "how often does this user feel X?"
		.index("by_profile_emotion", ["emotionalProfileId", "primaryEmotion"])

		// Theme analysis: "which life domains keep appearing?"
		.index("by_profile_theme", ["emotionalProfileId"])

		// Week-bounded range scans: intensity chart paging (current + earlier weeks).
		.index("by_profile_createdAt", ["emotionalProfileId", "createdAt"])

		// Model quality: compare classification accuracy across versions.
		.index("by_classifier_version", ["classifierVersion"])

		// Find sessions flagged as risky.
		.index("by_risk", ["riskFlag", "createdAt"])

		// Lookup by session (1:1).
		.index("by_session", ["sessionId"])

		// Cross-user week window scan for the weekly cohort aggregate
		// (jobs/cohortCounts.ts). The only index here not scoped to one profile.
		.index("by_createdAt", ["createdAt"]),

	// ===========================================================
	// 2. EMOTIONAL PROFILES
	// ===========================================================
	//
	// The pseudonymous emotional identity. Everything the
	// system "knows" about the user as a feeling human.
	//
	// Decoupled from auth so that a breach of this table
	// reveals emotional patterns but NO real-world identities.
	emotional_profiles: defineTable({
		// The badge push's missed-beat check (#700), so an award schedules at
		// most one per profile; once it has run, the next award schedules anew.
		// Written only by convex/achievements/push.ts.
		achievementPushCheck: v.optional(v.id("_scheduled_functions")),
		// --- Achievements (#685, #686) ---
		// When this profile's achievements were last backfilled. Until it is set,
		// awards (convex/achievements/award.ts) land quietly as backfill rows: no
		// push, no unlock moment. New profiles are stamped at creation: they have
		// nothing to backfill. Survives a data wipe.
		achievementsBackfilledAt: v.optional(v.number()),
		// Rolling average session duration in seconds.
		// Helps AI calibrate response length over time.
		averageSessionDuration: v.optional(v.number()),
		// The run recordActivity reset when a break's first action landed, kept
		// so a revive later that day can still restore it. Self-expiring: only
		// honoured within the revive window of `lastCoveredDay`.
		brokenStreak: v.optional(
			v.object({ lastCoveredDay: v.string(), streak: v.number() })
		),

		// --- Timestamps ---
		createdAt: v.number(),
		// When a second granted credit pack of this profile was refunded (#969):
		// flagged for admin (#971), nothing blocked. Set once, never cleared here.
		creditPackRefundsFlaggedAt: v.optional(v.number()),
		// The local month ("YYYY-MM") whose allotted credits were last refilled
		// (#966). Lazily, at the person's next credits read or write; never
		// stepped back when the timezone moves west.
		creditsMonthOf: v.optional(v.string()),

		// --- Cognition Layer: semantic memory pointer ---
		// Current semantic profile version (row in semantic_profiles).
		// Versions are append-only; this pointer selects the live one so a
		// bad agent pass is a one-step revert. Undefined until the Reflection
		// Agent writes the first version.
		currentSemanticProfileId: v.optional(v.id("semantic_profiles")),

		// --- Streak ---
		// Current run of consecutive active days. Resets after 48 hours.
		currentStreak: v.number(),

		// --- Data Wipe ---
		// Set to true when a data wipe is in progress.
		// Prevents duplicate wipe jobs from being scheduled.
		dataWipeInProgress: v.optional(v.boolean()),
		// Days showed up (glossary): local days with at least one action that
		// counts toward the streak, gaps allowed. Never resets; survives a data
		// wipe. Raised by recordActivity (#694); the Showing up ladder reads it.
		// Optional — rows predating it read as `?? 0`.
		daysShowedUp: v.optional(v.number()),
		dictationDailyResetAt: v.optional(v.number()),

		// --- Plus Dictation Usage (#558) ---
		// Seconds of Scribe dictation transcribed today; separate from vent's
		// budget. Lazy-reset to 0 when dictationDailyResetAt < startOfTodayUTC.
		dictationDailySecondsUsed: v.optional(v.number()),

		// --- Learned Patterns ---

		// Top 3-5 recurring emotion tags across sessions.
		// Updated incrementally after each session.
		// Powers faster pattern matching and context building.
		dominantEmotionTags: v.array(v.string()),
		// When Xolace last began erasing this account's content (#1008): a
		// data wipe asked for, or account deletion starting its drain. Never
		// cleared, so a deletion cancelled mid-drain still counts. Devices
		// drop words they kept from before it (`pieces.erasure.erasedAt`).
		erasedAt: v.optional(v.number()),

		firstSessionAt: v.optional(v.number()),
		// Latest frozen_days dayKey the app has acknowledged in-app (#436), so the
		// "a freeze kept your streak lit" banner shows once per freeze event.
		freezeAckedDay: v.optional(v.string()),

		// Top recurring words from the user's own language, by frequency.
		// Display forms are normalized (lowercased + trimmed) so "Stuck" and
		// "stuck" count as one. Recomputed after each session from a bounded
		// window. Powers the P5 words teaser (shows top 4); store ~10 to give
		// the future premium words screen headroom. Counts stay server-side —
		// never returned to the client while the feature is premium-gated.
		frequentWords: v.optional(
			v.array(v.object({ count: v.number(), word: v.string() }))
		),

		// runAt of the newest consolidation run whose insight set is published
		// (compounding/insightStore.endRun). An older run finishing late can't
		// write or keep rows past it. Absent until the first insight run ends.
		insightsRunAt: v.optional(v.number()),

		// When the Reflection Agent's consolidation pass last ran. Set ONLY by
		// that pass; anchors the activity gate (≥5 sessions OR ≥7 days since this
		// point). Undefined → anchor on firstSessionAt ?? createdAt. Cleared by
		// the data-wipe pipeline alongside currentSemanticProfileId.
		lastConsolidationAt: v.optional(v.number()),

		// Timestamp of most recent session.
		// Used for streak calculation, nudge timing,
		// and re-engagement logic.
		lastSessionAt: v.optional(v.number()),
		// The local day ("YYYY-MM-DD") daysShowedUp last counted. Survives a data
		// wipe with it, so a day the wipe emptied of activity can't count again.
		lastShowedUpDay: v.optional(v.string()),
		// The latest crisis text this account sent the Telegram bot (#772). A
		// repeat shares the first one's escalation event, and a chat can move to
		// another account, so the 72 h hold counts from this. Written only by
		// outreach/telegram/reply.ts.
		lastTelegramCrisisAt: v.optional(v.number()),

		// Longest streak ever reached. A record — it never decays, only grows
		// via Math.max on session completion. Optional for rows created before
		// this field existed; backfilled to currentStreak by migration.
		longestStreak: v.optional(v.number()),
		onboardingComplete: v.boolean(),

		// Session a free user bought Plus from at session-end's kindling upsell
		// (`paths.requestKindling`). The completion-time `generate.run` no-oped
		// on the free tier; `premium.onEntitlementActivated` re-queues it once
		// the webhook lands, then clears this. One slot — the latest wins.
		pendingKindlingSessionId: v.optional(v.id("sessions")),

		// Quotes the user has kept (daily_quotes.savedAt set). Maintained on
		// save/unsave like sessionCount is on session completion. Optional —
		// rows written before the archive shipped have no count; read as `?? 0`.
		savedQuoteCount: v.optional(v.number()),

		// MIRRORED: this field is the sort key of the `reflectionRank` aggregate
		// (convex/lib/aggregates.ts), which powers the profile percentile card.
		// Any new writer — insert, patch, or delete — must call the matching
		// rankInsert/rankReplace/rankDelete helper, or the aggregate drifts and
		// every user's percentile goes wrong with no error surfaced.
		sessionCount: v.number(),

		// Sparks (#680): credited by every achievement award in its own
		// transaction. `sparksEarned` is lifetime and only grows; `sparkBalance`
		// is what's left to spend. Optional — rows predating sparks read as
		// `?? 0`. Both survive a data wipe: they record showing up, not what was said.
		sparkBalance: v.optional(v.number()),
		sparksEarned: v.optional(v.number()),

		// Streak freezes on hand (#434): +1 per 7 consecutive qualifying days,
		// capped at FREEZE_CAP. Spent lazily by settleStreak (convex/streaks/state.ts).
		// Optional — rows predating freezes read as `?? 0`.
		streakFreezes: v.optional(v.number()),
		// Missed day a revive covered: streakState treats it as covered for the
		// gap check, with no activity_log or frozen_days row, so the graph still
		// shows it missed. Only the latest matters.
		streakRevivedDay: v.optional(v.string()),

		// Streak savers on hand (#435): +1 at each streak milestone
		// (convex/streaks/milestones.ts), capped at SAVER_CAP. Spent by an
		// explicit revive (convex/streaks/revive.ts). Optional — reads as `?? 0`.
		streakSavers: v.optional(v.number()),
		/**
		 * @deprecated Weekly talk time's marker (#596), unused since credits
		 * refill monthly (#966); `creditsMonthOf` replaced it.
		 */
		// DEPRECATED(remove-after: data): nothing reads or writes it; drop once no row carries it (DEPRECATIONS.md).
		talkWeekOf: v.optional(v.string()),

		// When the user typically processes. Learned from
		// session timestamps. Null until 5+ sessions.
		// Used for contextual nudge timing.
		typicalUsagePattern: v.optional(
			v.object({
				dayOfWeek: v.number(), // 0-6, Sunday = 0
				hourOfDay: v.number(), // 0-23
			})
		),

		// --- Steadiness (#535) ---
		// When each domain first left warming. Outlives the session that unlocked
		// it, so travel or retention leaving fewer days never re-locks it or
		// replays its beat. Dropped by retention once a domain has no readings;
		// cleared by the data wipe. One entry per domain at most.
		unlockedDomains: v.optional(
			v.array(v.object({ at: v.number(), domain: domainValidator }))
		),
		updatedAt: v.number(),

		// --- Voice Vent Usage ---
		// Rolling daily counter for ElevenLabs conversational AI minutes used.
		// Lazy-reset to 0 when ventDailyResetAt < startOfTodayUTC.
		ventDailyMinutesUsed: v.optional(v.number()),
		// UTC midnight timestamp of the last reset. Used for lazy daily reset logic.
		ventDailyResetAt: v.optional(v.number()),
	})
		// Admin's flagged list (#971): only flagged rows sort at or after 0.
		.index("by_creditPackRefundsFlaggedAt", ["creditPackRefundsFlaggedAt"]),

	// ===========================================================
	// 9. ESCALATION EVENTS
	// ===========================================================
	//
	// When the AI detects signals suggesting clinical-level need.
	// The most safety-critical entity in the system.
	//
	// IMPORTANT: Escalation events are NEVER deleted, even if
	// the user deletes their account. They are retained in
	// anonymized form (emotionalProfileId stripped) for safety
	// auditing. This exception MUST be disclosed in the privacy
	// policy and consent flow.
	//
	escalation_events: defineTable({
		// What the system did.
		actionTaken: v.union(
			v.literal("resources_shown"), // Showed support resources
			v.literal("warm_handoff_offered"), // Offered to connect to help
			v.literal("crisis_line_presented"), // Presented crisis hotline
			v.literal("session_redirected") // Redirected session flow
		),

		createdAt: v.number(),
		// Optional: stripped during account deletion anonymization.
		emotionalProfileId: v.optional(v.id("emotional_profiles")),
		// The follow-up open when a channel crisis came in (#772).
		followUpCardId: v.optional(v.id("follow_up_cards")),
		// The inbound update a channel crisis came in on (#772).
		inboundEventId: v.optional(v.id("inbound_events")),

		// Which specific resources were presented.
		// Accepts both legacy string entries and structured Resource objects.
		resourcesPresented: v.array(v.union(v.string(), resourceValidator)),
		reviewedAt: v.optional(v.number()),

		// The admin who reviewed it (their Clerk user id), from admin's
		// Escalations page (#992). Absent on rows reviewed before that.
		reviewedBy: v.optional(v.string()),

		// --- Human Review ---
		// For safety team oversight.
		reviewedByHuman: v.boolean(),
		reviewerNotes: v.optional(v.string()),
		// The session that escalated. Absent for a channel message (#772).
		sessionId: v.optional(v.id("sessions")),

		// Where the crisis was raised. Absent = "session" (rows before #772).
		source: v.optional(escalationSourceValidator),

		// 0.0-1.0. AI's confidence in the risk assessment.
		triggerConfidence: v.number(),

		// Brief factual description of what triggered the flag.
		// NOT the raw text — a clinical-style summary.
		// POLICY: Stores ONLY model confidence categories and trigger
		// type descriptions. NEVER paraphrased user language.
		triggerEvidence: v.string(),

		// What triggered the escalation.
		triggerType: v.union(
			v.literal("explicit_crisis_language"), // Direct self-harm references
			v.literal("implicit_risk_language"), // "I can't do this anymore" in context
			v.literal("pattern_escalation"), // Cumulative intensity trend across sessions
			v.literal("crisis_keywords"), // Keyword/phrase match
			v.literal("user_requested") // User asked for help directly
		),

		// How the user responded to the escalation.
		userResponse: v.optional(
			v.union(
				v.literal("engaged"), // Interacted with resources
				v.literal("dismissed"), // Closed/skipped
				v.literal("no_response") // Didn't interact
			)
		),
	})
		// Safety review: full escalation history for a user.
		.index("by_profile", ["emotionalProfileId", "createdAt"])

		// Lookup all events for a session.
		.index("by_session", ["sessionId"])

		// One channel crisis event per open follow-up (#772).
		.index("by_card", ["followUpCardId"])

		// Unreviewed events queue.
		.index("by_review_status", ["reviewedByHuman", "createdAt"])

		// By trigger type for systemic analysis.
		.index("by_trigger_type", ["triggerType", "createdAt"]),

	// An event check-in candidate (#1084): an outreach to make on `dueAt`
	// around a memory item's day (an upcoming event; later an anticipated
	// moment). The sweep asks the memory gate whether the item is still in
	// reach, hands what is to the outreach router, and deletes the row; a
	// yearly event's next one is planned then. Written by memory/checkIns.ts.
	// Personal data: purged with its item (lib/sessionCascade.ts, a forget's
	// purge), by turning memory off, the data wipe and account deletion
	// (memory/items.ts).
	event_check_ins: defineTable({
		// The day it is about, "YYYY-MM-DD": one check-in per occurrence.
		date: v.string(),
		dueAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		itemId: v.id("memory_items"),
		// "day_after": the one the morning after a one-off upcoming event,
		// asking how it went. Absent: the one on its day (every row before it).
		kind: v.optional(v.literal("day_after")),
	})
		.index("by_dueAt", ["dueAt"])
		.index("by_itemId", ["itemId"])
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		// Their day-of rows (no `kind`) already due: what a day-after one gives
		// way to.
		.index("by_emotionalProfileId_and_kind_and_dueAt", [
			"emotionalProfileId",
			"kind",
			"dueAt",
		]),

	// ===========================================================
	// 8. EXERCISES
	// ===========================================================
	//
	// Micro-exercise library. Authored content, not user-generated.
	// Seeded with 15-20 exercises at launch. No CMS needed.
	//
	exercises: defineTable({
		// Whether this exercise is currently available.
		active: v.boolean(),

		createdAt: v.number(),

		// Estimated total duration in minutes.
		estimatedMinutes: v.number(),

		// Intensity range where this exercise is appropriate.
		// High-intensity panic needs different grounding than
		// low-level unease.
		intensityRange: v.object({
			max: v.number(),
			min: v.number(),
		}),

		// Ordered steps.
		steps: v.array(
			v.object({
				breathCycles: v.optional(v.number()),
				breathPattern: v.optional(
					v.union(
						v.literal("physiological_sigh"),
						v.literal("extended_exhale"),
						v.literal("slow_exhale")
					)
				),
				content: v.string(),
				defaultContent: v.optional(v.string()),
				durationSeconds: v.optional(v.number()),
				hapticIntensity: v.optional(
					v.union(v.literal("light"), v.literal("medium"), v.literal("heavy"))
				),
				order: v.number(),
				promptMaxSeconds: v.optional(v.number()),
				promptPlaceholder: v.optional(v.string()),
				slotKeys: v.optional(v.array(v.string())),
				syncToBreath: v.optional(v.boolean()),
				type: v.union(
					v.literal("text"),
					v.literal("timer"),
					v.literal("prompt"),
					v.literal("breath"),
					v.literal("haptic"),
					v.literal("private_prompt")
				),
			})
		),

		// Which emotions this exercise is suited for.
		targetEmotions: v.array(v.string()),
		// Internal title for admin/debugging.
		title: v.string(),

		// Exercise type — determines rendering in the app.
		type: v.union(
			v.literal("breathing"),
			v.literal("body_scan"),
			v.literal("grounding"),
			v.literal("self_compassion"),
			v.literal("cognitive_reframe"),
			v.literal("visualization"),
			v.literal("journaling_prompt")
		),
		updatedAt: v.number(),
	})
		.index("by_active", ["active"])
		.index("by_title", ["title"]),

	// ===========================================================
	// 12. FEEDBACK
	// ===========================================================
	//
	// User feedback tied to emotional profile.
	// Four types: mood_heavier (session end), mood_unsure (session end),
	// mirror_miss (clarify state), gave_up (gave-up state). `general` was
	// Settings' "Send feedback": product feedback, saved into
	// `product_feedback` since #1068 and moved there by
	// `migrations:moveGeneralFeedback` (ADR 0010). It stays in the union for
	// old builds' calls and for rows from before the migration runs.
	//
	feedback: defineTable({
		createdAt: v.number(),
		// Optional ONLY because account deletion anonymizes in place: the owner
		// link and `text` are stripped, the structural signal (type,
		// selectedOption, turnIndex) is retained. Always set on insert.
		emotionalProfileId: v.optional(v.id("emotional_profiles")),
		// gave_up: "mirror_kept_missing" | "figured_it_out" | "needed_to_vent"
		// mood_heavier: "mirror_missed" | "life_is_heavy" | "something_else"
		// mood_unsure: "felt_ok_while_here" | "still_processing" | "too_many_things" | "something_else"
		// mirror_miss: "wrong_emotion" | "too_surface_level" | "close_but_not_quite" | "missed_the_main_thing"
		selectedOption: v.optional(v.string()),
		// Required for mirror_miss and gave_up. Optional for general and mood_heavier.
		sessionId: v.optional(v.id("sessions")),
		// general: max 1000 chars; mood_heavier/mood_unsure: max 300 chars; mirror_miss: max 100 chars
		text: v.optional(v.string()),
		// mirror_miss only: 0 = first clarify attempt, 1 = second (final).
		// Range: 0..MAX_TURNS-1
		turnIndex: v.optional(v.number()),
		type: v.union(
			v.literal("general"),
			v.literal("mood_heavier"),
			v.literal("mood_unsure"),
			v.literal("mirror_miss"),
			v.literal("gave_up")
		),
	})
		.index("by_profile", ["emotionalProfileId"])
		.index("by_profile_and_created", ["emotionalProfileId", "createdAt"])
		.index("by_profile_and_type_and_created", [
			"emotionalProfileId",
			"type",
			"createdAt",
		]),

	// ===========================================================
	// 20. FOLLOW-UP CARDS
	// ===========================================================
	//
	// One row per follow-up workflow execution. A session that left
	// something unresolved (escalation, gave_up, or AI-flagged) earns a
	// durable check-in. The Workflow owns this card's lifecycle; the app
	// reads it on open and surfaces a detached BottomSheet when it is "ready".
	//
	// At most ONE active (pending|ready) card exists per profile at a time
	// (enforced by startFollowUpWorkflow's idempotency + weight-aware
	// supersede). Privacy: rows + the owning workflow are purged in
	// dataWipe / accountDeletion.
	//
	follow_up_cards: defineTable({
		// The anchor's answer the user gave (#1103), beside the `userResponse`
		// it reads as. Absent on a response alone (old builds, Telegram, a
		// dismiss) and on cards answered before #1103.
		anchorAnswer: v.optional(anchorAnswerValidator),
		// The day of the anchored upcoming event (#1107), "YYYY-MM-DD" on
		// their calendar: the question asks `anchorQuestionAfter` once that
		// day is over where they are (`followUps/eventVersion.ts`).
		anchorDate: v.optional(v.string()),
		// The anchored memory item (#1104): the tool the user said helped in
		// this session, picked by the rewrite after extraction
		// (`followUps/rewrite.ts`). An answer credits exactly this tool.
		anchorItemId: v.optional(v.id("memory_items")),
		// What the check-in asks about (#1104). Absent: the mirror, asked in
		// `cardText`. Set once, by the rewrite, never on an acute card.
		anchorKind: v.optional(anchorKindValidator),
		// The anchor's question, beside `cardText`, which stays the feeling
		// question old builds, the nudge and the widget read (ADR 0005).
		anchorQuestion: v.optional(v.string()),
		// An event anchor's question once its day is over (#1107): how it
		// went. `anchorQuestion` asks ahead of it, through its day.
		anchorQuestionAfter: v.optional(v.string()),

		// What the card should say in-app. Generated (Haiku) at workflow start
		// from the session's mirror + classifier data, or FALLBACK_FOLLOWUP_CARD
		// on outage — so the sheet always has text and never renders a spinner.
		cardText: v.string(),

		// The compounding domain the card names (#522). Set → the push and the
		// widget stay generic, since the lock screen isn't private (ADR 0005).
		compoundingDomain: v.optional(domainValidator),

		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),

		// Whether the triggering session was escalation-derived. Gates the
		// "resources are still here" link in the UI, and keeps the card text off
		// public surfaces (ADR 0005, `followUps/publicSurface`).
		escalationDerived: v.boolean(),
		// First viewing, never re-stamped: a shown card expires
		// WAITING_CARD_LIFETIME_MS after it. Absent on cards shown before B1.
		firstShownAt: v.optional(v.number()),
		// The user's told tools that fit what the check-in is about best
		// first (#1108), ranked as recall ranks tools (fit × weight) when it
		// is first shown (`followUps/nextStep.ts`). Absent until then, and
		// with memory off; the check-in's next step falls back to weight.
		fittingTools: v.optional(v.array(v.id("memory_items"))),
		// Their own words after a good answer (#1109: What helped?, What got
		// you there?), sent to memory extraction: when, and the new items
		// kept from them, which the check-in's "I'll remember that…" line
		// shows and its Undo forgets (`followUps/whatHelped.ts`). Absent
		// until sent, and with memory off.
		helpedNote: v.optional(
			v.object({
				at: v.number(),
				kept: v.optional(v.array(v.id("memory_items"))),
				// New versions of older items the note kept: a retried save
				// embeds them again, and Undo never forgets them.
				revised: v.optional(v.array(v.id("memory_items"))),
			})
		),
		// The tool they picked under What helped? (#1109), its newest
		// version then: the answer credits it (`memory/tools.creditAnswer`).
		// Absent: no pick, or its Undo; and with memory off.
		helpedPick: v.optional(
			v.object({ at: v.number(), itemId: v.id("memory_items") })
		),
		// The last What helped? pick they undid (#1114): when, and the tool
		// it named, so the admin memory view can say why a credit moved
		// back. Read by nothing the user sees; cleared with memory off.
		helpedPickUndone: v.optional(
			v.object({ at: v.number(), itemId: v.id("memory_items") })
		),
		// When its one nudge goes, in place of the workflow's fixed cadence
		// (#1110): an anchored event's, 10:00 the morning after it where they
		// are, past their quiet window (`followUps/nudge.ts`). Kept even when
		// that falls after the card's expiry, which sends none. Absent: the
		// cadence nudges.
		nudgeAt: v.optional(v.number()),
		// When `markReturn` flipped it to ready (the person came back).
		// Absent on cards made ready before B1.
		readyAt: v.optional(v.number()),
		resolvedAt: v.optional(v.number()),

		// The session that triggered this follow-up.
		sessionId: v.id("sessions"),
		// Latest viewing; `markShown` re-stamps it on every re-show.
		shownAt: v.optional(v.number()),

		// "pending"    — workflow active, card not yet due
		// "ready"      — user returned (or nudge fired); show on next open
		// "shown"      — card was rendered in-app, awaiting user response
		// "resolved"   — user tapped a response or dismissed
		// "expired"    — workflow timed out with no return, or shown and
		//                unanswered for WAITING_CARD_LIFETIME_MS (silent)
		// "superseded" — a newer, equal-or-higher-weight session replaced it;
		//                stays visible/tappable until an explicit user dismiss
		status: v.union(
			v.literal("pending"),
			v.literal("ready"),
			v.literal("shown"),
			v.literal("resolved"),
			v.literal("expired"),
			v.literal("superseded")
		),

		// The follow-up cadence tier, computed at workflow start from session
		// weight. Drives sleep durations, push content, and the UI variant.
		tier: v.union(
			v.literal("acute"), // safeguard crisis — presence-first, wound-free push
			v.literal("elevated"), // elevated / grief|shame intensity≥7 / gave_up
			v.literal("standard") // classifier flag, intensity < 7
		),
		// The tool its next step offered that they said they'd do now
		// (#1108): when, which tool, and when a later answer credited it
		// (`memory/tools.creditAnswer`), so it is credited once.
		toolStarted: v.optional(
			v.object({
				at: v.number(),
				creditedAt: v.optional(v.number()),
				itemId: v.id("memory_items"),
			})
		),

		// User's response to the check-in card. null until resolved/dismissed.
		userResponse: v.optional(
			v.union(
				v.literal("lighter"), // "Feeling lighter now"
				v.literal("still_here"), // "Still sitting with it"
				v.literal("heavier"), // "Got heavier actually"
				v.literal("processed"), // "I worked through it"
				v.literal("vent"), // "Let it out" → opened a fresh reflect session
				v.literal("dismissed") // Tapped away without responding
			)
		),

		// The Workflow that owns this card's lifecycle. Branded WorkflowId.
		workflowId: vWorkflowId,
	})
		// App open query: "is there a ready/pending card for this user?"
		.index("by_profile_status", ["emotionalProfileId", "status", "createdAt"])

		// Daily quote day-shape: answers given on one of their days (#1105).
		.index("by_profile_resolvedAt", ["emotionalProfileId", "resolvedAt"])

		// Profile screen: follow-up history, newest first.
		.index("by_profile_created", ["emotionalProfileId", "createdAt"])

		// Outreach router: is an escalation-derived card still open? (#760)
		.index("by_profile_escalation_status", [
			"emotionalProfileId",
			"escalationDerived",
			"status",
		])

		// Workflow cancellation / onComplete lookup.
		.index("by_workflow", ["workflowId"])

		// Session cascade delete (lib/sessionCascade.purgeSessions).
		.index("by_session", ["sessionId"]),

	// The structured half of a check-in answer (issue #447): what the user wrote
	// or chose AFTER picking a chip. Kept off `follow_up_cards` so that table
	// stays lean and its `userResponse` enum stays the single outcome field.
	// At most one row per card (followUpResponses.record upserts). Dies with its
	// card — see deleteResponsesForCard.
	follow_up_responses: defineTable({
		cardId: v.id("follow_up_cards"),
		createdAt: v.number(),
		// Denormalized from the card so consolidation can read a profile's
		// responses without walking cards.
		emotionalProfileId: v.id("emotional_profiles"),
		// Which option the user took from the "heavier" menu, if any.
		heavierChoice: v.optional(
			v.union(
				v.literal("crisis_resources"),
				v.literal("music"),
				v.literal("support_audio"),
				v.literal("library")
			)
		),
		// "What helped?" (lighter / processed). Trimmed; absent when blank.
		reflectionText: v.optional(v.string()),
		// The user asked for the reflection to go to peer-reflections. Intent
		// only — sharing itself runs through the existing consent flow.
		shareRequested: v.boolean(),
		// When the share job was first enqueued (#449). Set once and never
		// cleared, so share → private → share can't contribute twice.
		shareScheduledAt: v.optional(v.number()),
		updatedAt: v.number(),
	})
		.index("by_card", ["cardId"])
		.index("by_profile_created", ["emotionalProfileId", "createdAt"]),

	// A missed day a streak freeze bridged (#434). Never an activity_log row —
	// the log stays an honest record of showing up; this gives the contribution
	// graph its third (frozen) state. dayKey is persisted once, at settle time.
	frozen_days: defineTable({
		createdAt: v.number(),
		dayKey: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
	}).index("by_emotionalProfileId_and_dayKey", [
		"emotionalProfileId",
		"dayKey",
	]),

	// A gift offer shown in the app (#1035): Xolace inviting the user to give
	// a gift. One row per show, so the 30-day gap and the dismissal count
	// survive a reinstall. Never outreach. Deleted with the account and on a
	// data wipe.
	gift_offers: defineTable({
		// The show passed without a tap on it (it timed out or was closed).
		dismissedAt: v.optional(v.number()),
		moment: giftOfferMomentValidator,
		// They tapped it and the give screen opened.
		openedAt: v.optional(v.number()),
		profileId: v.id("emotional_profiles"),
		// `gifting_season` only: which season in which year ("december_holidays:2026").
		seasonKey: v.optional(v.string()),
		// The session in play when it showed, for the shared one-offer-per-session budget.
		sessionId: v.optional(v.id("sessions")),
		shownAt: v.number(),
	}).index("by_profileId_and_shownAt", ["profileId", "shownAt"]),

	// A gift's name and note that passed the letters check before payment
	// (#1026), as a hash of the words, never the words: signing a gift
	// takes only words a row here vouches for, and uses the row up. Deleted
	// at `expiresAt`, and with the giver's account.
	gift_signature_checks: defineTable({
		// When they passed: they sign only a gift recorded since.
		checkedAt: v.number(),
		expiresAt: v.number(),
		hash: v.string(),
		profileId: v.id("emotional_profiles"),
	}).index("by_profileId_and_hash", ["profileId", "hash"]),

	// A gift (#1022, ADR 0009): credits or a month of Plus a giver bought for
	// someone else, recorded once per store transaction (#1024) from
	// RevenueCat's pack webhook or the app's action right after the purchase.
	// The giver's own balance is never credited. `code` is what the claimer
	// types or the link carries: single use, never expires. Ids and amounts
	// only; nothing the giver typed lives here yet (#1026 adds the name and
	// note).
	gifts: defineTable({
		// When staff cancelled it (#1034), and which admin (their Clerk user
		// id). Set together, once, only on a gift cancelled from the admin app.
		cancelledAt: v.optional(v.number()),
		cancelledBy: v.optional(v.string()),
		// When it was claimed (#1025). Admin and refunds only: the giver
		// never sees it.
		claimedAt: v.optional(v.number()),
		// Who claimed it (#1025). Never shown to the giver. Stripped when the
		// claimer's account is deleted; the gift stays claimed.
		claimerProfileId: v.optional(v.id("emotional_profiles")),
		// "K7QX-29PM": 8 of `lib/shared.ts`'s `GIFT_CODE_ALPHABET`, grouped by four.
		code: v.string(),
		createdAt: v.number(),
		// The credits a credit gift gives; absent on a Plus month.
		credits: v.optional(v.number()),
		// The webhook event that recorded it; absent when the app's action did.
		eventId: v.optional(v.string()),
		// Who bought it. Optional so a deleted giver's unclaimed gifts can
		// stay claimable without them (#1022, account deletion).
		giverProfileId: v.optional(v.id("emotional_profiles")),
		kind: v.union(v.literal("credits"), v.literal("plus_month")),
		// The giver's typed name and note (#1026), both optional and set
		// together once, only after they passed the check
		// (`gift_signature_checks`); never changed after. Shown to whoever
		// holds the code. Erased with the giver's account.
		name: v.optional(v.string()),
		note: v.optional(v.string()),
		// A Plus month's promotional grant (#1028), from the claim that
		// started it. The gift stays "unclaimed", held for `claimerProfileId`,
		// until RevenueCat grants it ("granted"); "stopped" after the last
		// retry failed, until that claimer tries again. `endsAt` is fixed per
		// run of tries, so a retried grant matches the first (RevenueCat
		// ignores a grant ending within 2 h of another) and can't stack.
		// "waiting" (#1029): claimed by someone who had Plus, so the month
		// waits, in `claimedAt` order, until their Plus ends; the
		// entitlement-deactivated hook then starts it as a run of tries
		// ("trying", the gift already "claimed"), its end fixed from then.
		// Refunded (#1031): a month granted or being granted is "revoking"
		// until RevenueCat revokes its grant (`nextTryAt`: when the latest
		// revoke was due; it stays "revoking" if every try failed), then
		// "refunded", keeping `endsAt` as it ran; a waiting one turns
		// "refunded" with no `endsAt`, out of the queue.
		plusGrant: v.optional(
			v.union(
				v.object({
					attempts: v.number(),
					endsAt: v.number(),
					/**
					 * When the current try is due, or began once it has: a claim
					 * restarts a try long overdue.
					 */
					nextTryAt: v.number(),
					state: v.union(
						v.literal("trying"),
						v.literal("granted"),
						v.literal("stopped"),
						v.literal("revoking")
					),
					// "revoking" only (#1031): whether RevenueCat had confirmed the
					// grant when the refund came. False: the month never ran.
					wasGranted: v.optional(v.boolean()),
				}),
				v.object({
					// A month that ran and failed every try keeps its end, so a
					// grant RevenueCat applied after all isn't granted again.
					endsAt: v.optional(v.number()),
					state: v.literal("waiting"),
				}),
				v.object({
					endsAt: v.optional(v.number()),
					state: v.literal("refunded"),
					// As on "revoking": false for a month whose grant was never
					// confirmed, so it never ran. Absent: it ran, if it has `endsAt`.
					wasGranted: v.optional(v.boolean()),
				}),
				// Its claimer's account was deleted (#1033) while it waited or
				// was being granted: it went with them, out of the queue, and
				// is never granted. `endsAt` kept from a run it had.
				v.object({
					endsAt: v.optional(v.number()),
					state: v.literal("forfeited"),
				})
			)
		),
		productId: v.string(),
		// When the store refunded it to the giver (#1030). Set whatever its
		// status: an unclaimed gift turns "refunded", a claimed one stays
		// "claimed" (the giver learns only that) and its credits are taken
		// back (`credits/refunds.ts`). Counts toward the giver's
		// repeated-refund flag.
		refundedAt: v.optional(v.number()),
		// Who recorded it: RevenueCat's webhook, or the giver's app right
		// after the purchase. Not "claim": that is the recipient's word.
		source: v.union(v.literal("webhook"), v.literal("app")),
		// "unclaimed" until claimed (#1025), cancelled by staff or refunded
		// (#1030). Only "unclaimed" can be claimed.
		status: v.union(
			v.literal("unclaimed"),
			v.literal("claimed"),
			v.literal("cancelled"),
			v.literal("refunded")
		),
		// The store's transaction id, as for `credit_pack_grants`.
		transactionId: v.string(),
	})
		.index("by_code", ["code"])
		.index("by_transactionId", ["transactionId"])
		// The giver's list, newest first.
		// eslint-disable-next-line @convex-dev/no-duplicate-indexes
		.index("by_giverProfileId", ["giverProfileId"])
		// A giver's refunded gifts, for the repeated-refund flag (#1030).
		.index("by_giverProfileId_and_refundedAt", ["giverProfileId", "refundedAt"])
		// Erasure reads every gift a profile claimed, credits too, in creation order.
		// eslint-disable-next-line @convex-dev/no-duplicate-indexes
		.index("by_claimerProfileId", ["claimerProfileId"])
		// The hourly sweep's waiting months (#1029).
		.index("by_plusGrantState", ["plusGrant.state"])
		// One claimer's Plus months in one state, by end: what runs, what waits.
		.index("by_claimer_and_plusGrant", [
			"claimerProfileId",
			"plusGrant.state",
			"plusGrant.endsAt",
		])
		// One claimer's waiting months in claim order (#1029), read a few at a time.
		.index("by_claimer_and_plusGrant_claimedAt", [
			"claimerProfileId",
			"plusGrant.state",
			"claimedAt",
		]),

	// Which source image a processed WebP was made from, noted by import
	// compare (convex/imports/imageSources.ts). The browser's encoder makes
	// different bytes than the scripts' sharp, so a re-dropped source would
	// otherwise always look like a new image. Staff-only, no client reads.
	image_sources: defineTable({
		sourceSha256: v.string(), // hex SHA-256 of the dropped file
		webpSha256: v.string(), // hex SHA-256 of the WebP, as in its R2 key
	}).index("by_webpSha256_and_sourceSha256", ["webpSha256", "sourceSha256"]),

	import_items: defineTable({
		action: v.union(
			v.literal("rejected"),
			v.literal("changed"),
			v.literal("new"),
			v.literal("unchanged")
		),
		attempt: v.optional(v.number()), // 1 on the first apply; Retry bumps it
		// A fingerprint of the stored row at compare (imports/plan.ts versionOf);
		// absent for a new item. Apply fails the item if the row has moved on since.
		baseVersion: v.optional(v.string()),
		// Fields that differ from what's stored, as display strings.
		changes: v.optional(
			v.array(
				v.object({
					after: v.optional(v.string()),
					before: v.optional(v.string()),
					field: v.string(),
					long: v.optional(v.boolean()), // a body or transcript: shown as a line diff
				})
			)
		),
		failure: v.optional(v.object({ message: v.string(), step: v.string() })),
		media: v.optional(
			v.array(
				v.object({
					bytes: v.number(),
					kind: v.union(
						v.literal("audio"),
						v.literal("cover"),
						v.literal("thumb")
					),
					name: v.string(),
				})
			)
		),
		// What the upsert writes, as JSON, re-validated when it runs: a run can
		// sit in review across a deploy that changes the record shapes.
		payload: v.optional(v.string()),
		phase: v.number(), // applied in phase order: sources, then entries, then hubs
		rejection: v.optional(v.string()), // the hard gate that blocks it
		runId: v.id("import_runs"),
		skipped: v.boolean(), // left out by the reviewer
		slug: v.string(),
		status: v.optional(
			v.union(
				v.literal("queued"),
				v.literal("processing"),
				v.literal("live"),
				v.literal("needs_review"),
				v.literal("draft"),
				v.literal("retired"),
				v.literal("failed")
			)
		),
		step: v.optional(v.string()), // the workflow step running now
		title: v.string(),
		type: v.union(
			v.literal("source"),
			v.literal("entry"),
			v.literal("hub"),
			v.literal("narration"),
			v.literal("topic"),
			v.literal("track")
		),
		// R2 objects compare minted upload URLs for; apply checks they arrived.
		uploads: v.optional(
			v.array(v.object({ bytes: v.number(), key: v.string() }))
		),
		warnings: v.optional(v.array(v.string())), // soft gates: applied anyway
		workflowId: v.optional(vWorkflowId), // set once the item's workflow starts
	}).index("by_runId_and_status_and_phase", ["runId", "status", "phase"]),

	// ===========================================================
	// ADMIN IMPORTS (admin v1 step 6c, docs/plan/admin-v1.md)
	// ===========================================================
	//
	// A batch of records dropped into the admin, compared against what's
	// stored, reviewed, then applied one workflow per item
	// (convex/imports/apply.ts). Staff-only: read and written only through
	// convex/admin/imports.ts.
	import_runs: defineTable({
		appliedAt: v.optional(v.number()),
		// Per diff action, fixed at compare.
		counts: v.object({
			changed: v.number(),
			new: v.number(),
			rejected: v.number(),
			unchanged: v.number(),
		}),
		createdBy: v.string(), // Clerk subject of the staff member
		createdByName: v.string(), // their name as the token had it, for the list
		failed: v.number(), // items failed right now; Retry takes one off
		files: v.string(), // what was dropped, e.g. "2 JSON, 3 markdown, 4 media"
		finishedAt: v.optional(v.number()),
		// Item workflows started and not yet finished. When it reaches 0 the
		// next phase starts, so finishing items never read the whole run.
		inFlight: v.number(),
		number: v.number(), // 1, 2, 3…: the run's name and its link
		// uploading → review → applying → done, or discarded before applying.
		state: v.union(
			v.literal("uploading"),
			v.literal("review"),
			v.literal("applying"),
			v.literal("done"),
			v.literal("discarded")
		),
		target: v.union(v.literal("library"), v.literal("audio")),
	}).index("by_number", ["number"]),

	// One row per provider update a channel's webhook received (Telegram
	// first), deduped on (channel, providerEventId). Payload text is stripped
	// once processed; rows are deleted after 30 days.
	inbound_events: defineTable({
		channel: outreachChannelValidator,
		externalId: v.string(),
		// SHA-256 of a `/start <token>` link token (#766). The webhook strips
		// the token from the payload before storing; cleared once processed.
		linkTokenHash: v.optional(v.string()),
		payload: v.any(),
		providerEventId: v.string(),
		receivedAt: v.number(),
		// Set when the stuck-row cron put it back on the pool (#773); a row
		// still stuck after that is marked `failed`.
		requeuedAt: v.optional(v.number()),
		status: inboundStatusValidator,
		// The pool job handling it (#773): while that is still queued or
		// running, the stuck-row cron leaves the row alone.
		workId: v.optional(vWorkIdValidator),
	})
		.index("by_channel_event", ["channel", "providerEventId"])
		// A chat's updates, for account deletion and a data wipe (#773).
		.index("by_channel_external", ["channel", "externalId"])
		.index("by_status_received", ["status", "receivedAt"])
		.index("by_received", ["receivedAt"]),

	// Intent-only premium teaser waitlist. During the pre-billing phase, tapping a
	// blurred insight teaser records a "notify me" intent here (no price, no IAP).
	// One row per profile per feature; idempotent on re-tap.
	insight_waitlist: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		// Which teaser drove the intent. Constrained to the known insight features.
		feature: insightFeatureValidator,
		joinedAt: v.number(),
	}).index("by_profile_feature", ["emotionalProfileId", "feature"]),

	// ===========================================================
	// 3b. INTAKE RESPONSES
	// ===========================================================
	//
	// The post-signup segmentation questionnaire (T3, issue #234). One row per
	// profile, written by `intake.complete` (v1) or `intake/v2.complete` in the
	// same transaction that flips `emotional_profiles.onboardingComplete`; a v2
	// row gains its deferred answers later through `intake/deferred.record`.
	//
	// Named typed columns, not EAV and not a JSON blob: 11 fixed questions is
	// not a dynamic form engine, and the consumers (ai/context.ts, follow-up
	// cadence, cohort segmentation) read these as typed enums with no cast.
	//
	// Pseudonymous side — every answer is about a feeling human.
	// "prefer_not_to_say" is a real value everywhere it appears; an absent
	// field means only "the branch never fired" (the series pair below).
	//
	// Lifecycle: purged by dataWipe and accountDeletion; deliberately NOT aged
	// out by dataRetentionPreference (see CONTEXT.md, "Intake, and the two
	// onboardings").
	intake_responses: defineTable({
		completedAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),

		// Questionnaire revision this row was captured under. A stamp, NOT a
		// gate — bumping it never re-prompts anyone. A future re-run is a
		// considered migration that flips `onboardingComplete` back to false.
		intakeVersion: v.number(),

		// The ten answer columns (Q2–Q11), all optional on the row: a v2 intake
		// (#715) saves only what the first answer told us and the deferred
		// questions fill the rest later. Derived from the `intake.complete` args
		// so the two can never drift.
		...intakeRowAnswerValidators,
	}).index("by_profile", ["emotionalProfileId"]),

	// Who blocked whom: hiding or reporting a letter means its sender is
	// never matched to that recipient again (#750). Unhide keeps it.
	letter_blocks: defineTable({
		cause: v.union(v.literal("hide"), v.literal("report")),
		createdAt: v.number(),
		recipientProfileId: v.id("emotional_profiles"),
		senderProfileId: v.id("emotional_profiles"),
	})
		.index("by_pair", ["recipientProfileId", "senderProfileId"])
		// A sender's account deletion (decision B).
		.index("by_sender", ["senderProfileId"]),

	// One row per person who has answered the offer or sent a letter: the
	// opt-in, the matching pool state, and the sender's caps. No row = opt-in
	// unset, never sent. Server-only: no client reads it whole.
	letter_profiles: defineTable({
		// Copied from the latest eligible session (§5); cleared when not.
		aim: v.optional(letterAimValidator),
		band: v.optional(bandValidator),
		emotionalProfileId: v.id("emotional_profiles"),
		// Resolved recipient language: their sessions' (slice 6), else their
		// locale's. Absent = unknown, never matched.
		language: v.optional(v.string()),
		// 0 until their first letter, so never-received sorts first.
		lastReceivedAt: v.number(),
		// The sender's local day (YYYY-MM-DD) of their last stored letter: the
		// 1-a-day cap. A withdraw doesn't give it back.
		lastSentDay: v.optional(v.string()),
		// A late re-check found this sender at risk after they were told their
		// letter was on its way: intake's care shows at their next open, then
		// `letters.status.lateRiskShown` clears it.
		lateRisk: v.optional(lateRiskValidator),
		// The device locale sent with Yes.
		locale: v.optional(v.string()),
		metadataAt: v.optional(v.number()),
		optIn: v.optional(optInValidator),
		optInAt: v.optional(v.number()),
		pausedBy: v.optional(v.union(v.literal("strikes"), v.literal("admin"))),
		// A silent pause on placing this sender's letters.
		pausedUntil: v.optional(v.number()),
		// Whether matching may pick them now. Always "out" unless optIn is yes.
		pool: poolValidator,
		// When `pool` may next change on its own.
		poolCheckAt: v.optional(v.number()),
		// Random, redrawn at each placement: the last rank.
		tiebreak: v.number(),
		// The letter waiting to be opened; it blocks another.
		unopenedLetterId: v.optional(v.id("letters")),
	})
		.index("by_profile", ["emotionalProfileId"])
		.index("by_pool_check", ["poolCheckAt"])
		.index("by_pool_aim", [
			"pool",
			"language",
			"aim",
			"band",
			"lastReceivedAt",
			"tiebreak",
		])
		.index("by_pool_band", [
			"pool",
			"language",
			"band",
			"lastReceivedAt",
			"tiebreak",
		])
		// Active pauses, for the admin list.
		.index("by_paused_until", ["pausedUntil"]),

	// What a person may read (#750): reported letters and held ones, nothing
	// else.
	letter_reviews: defineTable({
		createdAt: v.number(),
		decidedAt: v.optional(v.number()),
		// The deciding admin's Clerk subject.
		decidedBy: v.optional(v.string()),
		kind: v.union(v.literal("held"), v.literal("report")),
		letterId: v.id("letters"),
		// A report's reason.
		reason: v.optional(reportReasonValidator),
		// Cut when the reporter deletes their account (decision B).
		reporterProfileId: v.optional(v.id("emotional_profiles")),
		// The sender, once a wipe or their retention setting cut them from the
		// letter while this review was open (or a report came after their wipe,
		// from `letters.wipedSenderProfileId`), so a decision can still strike
		// them. Cleared when they delete their account.
		senderProfileId: v.optional(v.id("emotional_profiles")),
		state: v.union(
			v.literal("open"),
			v.literal("confirmed"),
			v.literal("dismissed")
		),
	})
		.index("by_state_created", ["state", "createdAt"])
		.index("by_letter", ["letterId"])
		// A reporter's deletion or wipe cuts them from their reports.
		.index("by_reporter", ["reporterProfileId"])
		// A sender's deletion closes the reviews a wipe moved them onto.
		.index("by_sender", ["senderProfileId"])
		// Reviewed text goes 30 days after the decision (decision B).
		.index("by_decided", ["decidedAt"]),

	// One row: what the hourly sweep last worked out for every client (§9).
	letter_stats: defineTable({
		// False while more letters wait than a week of placements.
		invite: v.boolean(),
		updatedAt: v.number(),
	}),

	// A held letter, or a report a person confirmed. Two in 90 days pause the
	// sender's letters for 30 (§8). No text.
	letter_strikes: defineTable({
		at: v.number(),
		cause: v.union(v.literal("held"), v.literal("report")),
		reviewId: v.id("letter_reviews"),
		senderProfileId: v.id("emotional_profiles"),
	})
		.index("by_sender_at", ["senderProfileId", "at"])
		// Strikes past `STRIKE_KEEP_DAYS` go (decision B).
		.index("by_at", ["at"]),

	// ===========================================================
	// LETTERS (B12, #743)
	// ===========================================================
	//
	// Short anonymous letters one person writes for a stranger; Xolace picks
	// who receives each. Spec: docs/plan/letters.md. Keyed on emotional
	// profiles, like every content table. Nothing here is ever returned that
	// tells a recipient who wrote a letter, or a sender who received it.
	//
	// One row per letter that was stored: passed, couldn't be checked, or held
	// as hostile. Fixable and at-risk letters are never stored (#750).
	letters: defineTable({
		// Received or acknowledged, the recipient side's last change.
		acknowledgedAt: v.optional(v.number()),
		// The sender's "For"; absent = anyone. Steers matching only.
		aim: v.optional(letterAimValidator),
		// When it passed the check: the FIFO key and the aim window's start.
		checkedAt: v.optional(v.number()),
		createdAt: v.number(),
		// Held by a late re-check, after the sender was told it was on its way:
		// its Sent row reads "This letter can't be sent" until they dismiss it.
		heldLate: v.optional(v.boolean()),
		hiddenAt: v.optional(v.number()),
		// From the check ("en" at launch).
		language: v.string(),
		openedAt: v.optional(v.number()),
		receivedAt: v.optional(v.number()),
		// Background re-checks spent on an unchecked letter.
		recheckCount: v.optional(v.number()),
		// When an unchecked letter's next re-check should have run. The sweep
		// re-checks one well past it, so a re-check that failed before writing
		// its outcome isn't lost until the letter is returned.
		recheckDueAt: v.optional(v.number()),
		// Set at placement.
		recipientProfileId: v.optional(v.id("emotional_profiles")),
		// Gone from the recipient at once; kept for review.
		reportedAt: v.optional(v.number()),
		// Optional so a deleted sender's received letter can stay with its
		// recipient, cut from the account (decision B).
		senderProfileId: v.optional(v.id("emotional_profiles")),
		// The latest Sent status the sender has seen.
		senderSeen: v.optional(senderSeenValidator),
		status: letterStatusValidator,
		// Trimmed, 40 to 500 characters.
		text: v.string(),
		// Held letters only: SHA-256 of the trimmed text, so the same words are
		// refused again without a model call or a second strike.
		textHash: v.optional(v.string()),
		// Server-only: the sender of a received letter their data wipe cut from
		// it (owner, 19 Nov 2026). Read only by the recipient's hide and report,
		// so the block is still written and a confirmed report still strikes.
		// Never returned, thrown or pushed; cleared on the sender's deletion.
		wipedSenderProfileId: v.optional(v.id("emotional_profiles")),
	})
		.index("by_sender_created", ["senderProfileId", "createdAt"])
		.index("by_sender_status", ["senderProfileId", "status"])
		.index("by_sender_hash", ["senderProfileId", "textHash"])
		.index("by_recipient_received", ["recipientProfileId", "receivedAt"])
		.index("by_status_checked", ["status", "checkedAt"])
		// Recent placements, for the invite backlog (§9).
		.index("by_received", ["receivedAt"])
		// A sender's deletion clears the link their wipe left (decision B).
		.index("by_wiped_sender", ["wipedSenderProfileId"]),

	library_entries: defineTable({
		active: v.boolean(),
		// Curator-only — never returned to readers (#387, #404).
		consentRecordedAt: v.optional(v.number()), // stories: required to publish
		contentNote: v.optional(v.string()), // curator's heads-up shown before a heavy body (#413)
		cover512Key: v.optional(v.string()), // ingest --cover-variants (#506): 512px WebP for small thumbnails
		cover1280Key: v.optional(v.string()), // ingest --cover-variants (#506): 1280px WebP; wins over coverKey
		coverKey: v.optional(v.string()), // ingest: R2 key of an uploaded cover, `library-thumb/<sha>.<ext>`; signed at read, wins over coverUrl
		coverThumbhash: v.optional(v.string()), // ingest --cover-variants (#507): base64 ThumbHash, the cover's load placeholder
		coverUrl: v.optional(v.string()), // else the primary subject's cover
		dek: v.string(),
		editedBy: v.optional(v.string()), // Clerk subject of the last admin edit; see audio_tracks
		kind: v.union(
			v.literal("explainer"),
			v.literal("advice"),
			v.literal("story")
		),
		lastReviewedAt: v.number(),
		newUntil: v.optional(v.number()),
		primarySubject: v.string(), // shelf home; also written as a `subject` facet
		publishedAt: v.optional(v.number()),
		readMin: v.number(), // computed at ingest
		reflectPrompt: v.optional(v.string()), // curator's "Reflect on this" opener; else a plain default (#413)
		retiredAt: v.optional(v.number()), // set when taken down after being live; tells Retired from Draft
		retrievedAt: v.optional(v.number()),
		reuse: v.union(
			v.literal("verbatim"),
			v.literal("adapted"),
			v.literal("original")
		),
		safetyReviewedAt: v.optional(v.number()), // explainers: required to publish
		// Browse search (#549): lowercase title, dek, subject, story descriptor and
		// facet words, written by ingest (library/search.ts searchTextOf).
		searchText: v.optional(v.string()),
		sha256: v.optional(v.string()), // ingest no-op gate: manifest record + body (#406)
		slug: v.string(),
		storyDescriptor: v.optional(v.string()), // stories: "a second-year student, 20"
		title: v.string(),
		updatedAt: v.optional(v.number()), // last write by the admin or an import
	})
		.index("by_slug", ["slug"])
		.index("by_active_and_kind", ["active", "kind"])
		// Explore's "Five minutes or less" (B6): short active reads.
		.index("by_active_and_readMin", ["active", "readMin"])
		.searchIndex("search_searchText", {
			filterFields: ["active"],
			searchField: "searchText",
		}),

	// One narrated clip per entry (#411, decision in #390). The R2-key +
	// sha256 + durationSec pattern of `audio_tracks`, not that table. Two
	// blobs: `previewKey` is a separate 30s cut anyone may stream; `key` is
	// only ever minted behind `requirePremium`. Retract with `active: false`.
	library_entry_audio: defineTable({
		active: v.boolean(),
		durationSec: v.number(), // of the full asset; the card's "M min listen"
		entryId: v.id("library_entries"),
		key: v.string(), // full asset — Plus only
		previewKey: v.string(), // truncated 30s asset — free
		sha256: v.string(), // full audio + transcript (the preview is cut from it): ingest no-op gate
		title: v.optional(v.string()), // the player's title for an adapted narration; else the entry's
	}).index("by_entryId", ["entryId"]),

	// GFM markdown (#386), kept off `library_entries` so lists skip it.
	library_entry_bodies: defineTable({
		entryId: v.id("library_entries"),
		markdown: v.string(),
	}).index("by_entryId", ["entryId"]),

	// Facets are generic (axis, slug) rows, not per-axis columns (ADR 0015),
	// so every value is indexable and a new axis needs no schema change.
	// `emotion` / `lifeArea` slugs come from lib/understandingVocab.ts.
	library_entry_facets: defineTable({
		axis: v.string(), // subject | audience | emotion | lifeArea | …
		entryId: v.id("library_entries"),
		slug: v.string(),
	})
		.index("by_entryId", ["entryId"])
		.index("by_axis_and_slug", ["axis", "slug"]),

	// What an entry draws on, one row per (entry, source) pair in manifest
	// order (#468, CONTEXT.md "Most entries are adapted from several
	// sources"). A publisher may appear twice with different pages.
	library_entry_sources: defineTable({
		author: v.optional(v.string()),
		entryId: v.id("library_entries"),
		order: v.number(),
		pageTitle: v.string(),
		pageUrl: v.optional(v.string()),
		retrievedAt: v.optional(v.number()),
		sourceId: v.id("library_sources"),
	}).index("by_entryId_and_order", ["entryId", "order"]),

	// Public totals, off `library_entries` because ingest `replace`s those
	// rows. Never decremented by wipe/deletion — only an undo of "helped"
	// subtracts (ADR 0016). Never seeded.
	library_entry_totals: defineTable({
		entryId: v.id("library_entries"),
		helped: v.number(),
		views: v.number(),
	}).index("by_entryId", ["entryId"]),

	// Plain text of what's said (CONTEXT.md "Library: transcript") — Plus only,
	// kept off `library_entry_audio` so card reads skip it.
	library_entry_transcripts: defineTable({
		entryId: v.id("library_entries"),
		text: v.string(),
	}).index("by_entryId", ["entryId"]),

	// An editor's ordered reading list. Items are a tagged union so a series
	// or app action can join later as a new variant (ADR 0015).
	library_hubs: defineTable({
		active: v.boolean(),
		cover1280Key: v.optional(v.string()), // ingest --cover-variants (#508): 1280px WebP; wins over coverKey (hubs are never shown small)
		coverKey: v.optional(v.string()), // ingest: R2 key of an uploaded cover, `hub-cover/<sha>.<ext>`; signed at read, wins over coverUrl
		coverThumbhash: v.optional(v.string()), // ingest --cover-variants (#508): base64 ThumbHash, the cover's load placeholder
		coverUrl: v.optional(v.string()),
		editedBy: v.optional(v.string()), // Clerk subject of the last admin edit; see audio_tracks
		intro: v.string(),
		items: v.array(
			v.union(
				v.object({
					entryId: v.id("library_entries"),
					kind: v.literal("entry"),
				}),
				v.object({
					audioTrackId: v.id("audio_tracks"),
					kind: v.literal("audio"),
				})
			)
		), // bounded by editorial practice (a hub is a short running order)
		retiredAt: v.optional(v.number()), // set when taken down after being live; tells Retired from Draft
		sha256: v.optional(v.string()), // ingest no-op gate (#406)
		slug: v.string(),
		title: v.string(),
		updatedAt: v.optional(v.number()), // last write by the admin or an import
	})
		.index("by_slug", ["slug"])
		.index("by_active", ["active"]),

	// What a reader leaves behind on an entry (#410, CONTEXT.md "Library:
	// finished, helped, saved"). Private: one row per (profile, entry), purged
	// by wipe and account deletion.
	library_reads: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		entryId: v.id("library_entries"),
		finishedAt: v.optional(v.number()), // reached the end AND dwelt; never shown
		helped: v.boolean(),
		lastReadAt: v.optional(v.number()), // last open or position write — orders Continue reading (#419)
		position: v.optional(v.number()), // resume: 0–1 of the scrollable body
		saved: v.boolean(),
		savedAt: v.optional(v.number()), // set on save, cleared on unsave — orders Saved, newest first
		viewedAt: v.optional(v.number()), // first reader open — the one view
	})
		.index("by_emotionalProfileId_and_entryId", [
			"emotionalProfileId",
			"entryId",
		])
		// Saved, newest first. Rows saved before `savedAt` existed sort last until backfilled.
		.index("by_emotionalProfileId_and_saved_and_savedAt", [
			"emotionalProfileId",
			"saved",
			"savedAt",
		])
		// finishedAt first so Continue reading only walks unfinished rows (#419).
		.index("by_emotionalProfileId_and_finishedAt_and_lastReadAt", [
			"emotionalProfileId",
			"finishedAt",
			"lastReadAt",
		]),

	// ===========================================================
	// LIBRARY — curated reading (#405, CONTEXT.md "Library", ADR 0015)
	// ===========================================================
	//
	// Shared catalogue rows, cascade-exempt like `audio_tracks`: no
	// sessionId/profileId, never touched by wipe or account deletion.
	// Written only by the curator ingest (scripts/library, #406); retraction
	// is `active: false`, never a delete (#404).
	//
	library_sources: defineTable({
		attributionText: v.string(), // required credit line, shown on every entry
		dropBrandingIfAdapted: v.boolean(), // no logo on an adapted entry's credit
		// Reuse terms belong to the source (#384).
		editedBy: v.optional(v.string()), // Clerk subject of the last admin edit; see audio_tracks
		licence: v.string(), // e.g. "OGL v3.0", "US public domain", "Xolace original"
		logoUrl: v.optional(v.string()), // stable URL (#386), not a signed one
		name: v.string(), // publisher, as credited: "NHS", "NIMH", "Xolace"
		permission: v.union(
			v.literal("not_required"),
			v.literal("granted"),
			v.literal("pending")
		),
		refreshDays: v.optional(v.number()), // verbatim refresh SLA, e.g. NHS = 7
		sha256: v.optional(v.string()), // ingest no-op gate (#406)
		slug: v.string(),
		updatedAt: v.optional(v.number()), // last write by the admin or an import
		url: v.optional(v.string()),
	}).index("by_slug", ["slug"]),

	// Where someone is in a support track (B6), for Explore's "Pick up where
	// you left off". Written by the player (`audio/progress:record`); music
	// isn't kept (it loops). Private: one row per (profile, track), purged by
	// wipe and account deletion like `library_reads`.
	listen_progress: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		finishedAt: v.optional(v.number()), // reached the end; cleared if started again
		positionSec: v.number(),
		trackId: v.id("audio_tracks"),
		updatedAt: v.number(), // last position write; orders Continue
	})
		.index("by_emotionalProfileId_and_trackId", [
			"emotionalProfileId",
			"trackId",
		])
		// finishedAt first so Continue only walks unfinished rows.
		.index("by_emotionalProfileId_and_finishedAt_and_updatedAt", [
			"emotionalProfileId",
			"finishedAt",
			"updatedAt",
		]),

	// One user of a memory backfill run, and how far it has read them.
	memory_backfill_users: defineTable({
		// The createdAt of the last session counted or read.
		after: v.optional(v.number()),
		backfillId: v.id("memory_backfills"),
		emotionalProfileId: v.id("emotional_profiles"),
		sessions: v.number(),
		sessionsDone: v.number(),
		state: v.union(
			v.literal("counting"),
			v.literal("waiting"),
			v.literal("done"),
			// Left out on resume: its step kept failing.
			v.literal("skipped")
		),
	})
		.index("by_backfillId_and_state", ["backfillId", "state"])
		.index("by_backfillId_and_emotionalProfileId", [
			"backfillId",
			"emotionalProfileId",
		])
		.index("by_emotionalProfileId", ["emotionalProfileId"]),

	// A memory backfill run (#1086): an ops step (`memory/backfill.ts`), never
	// on deploy. It finds its users, counts their sessions and what reading
	// them would cost, and only then, once started, reads them one step at a
	// time on the memory pool. `chain` names the step chain allowed to run:
	// pause and resume move it, so an older chain's next step stops.
	memory_backfills: defineTable({
		calls: v.number(),
		chain: v.number(),
		createdAt: v.number(),
		// The guess at what the run spends, in nanodollars, and its tokens.
		estimate: v.object({
			embeddingTokens: v.number(),
			inputTokens: v.number(),
			nanos: v.number(),
			outputTokens: v.number(),
		}),
		// The active scope's walk through `sessions.by_date`.
		findCursor: v.optional(v.string()),
		finishedAt: v.optional(v.number()),
		// The failed step's error, once its retries ran out.
		lastError: v.optional(v.string()),
		// Who asked: an admin's Clerk user id, absent from `bunx convex run`.
		requestedBy: v.optional(v.string()),
		scope: v.union(v.literal("active"), v.literal("users")),
		sessions: v.number(),
		sessionsDone: v.number(),
		// Sessions from here on; 0 for a full history.
		since: v.number(),
		startedAt: v.optional(v.number()),
		state: v.union(
			v.literal("finding"),
			v.literal("counting"),
			v.literal("ready"),
			v.literal("running"),
			v.literal("paused"),
			v.literal("stalled"),
			v.literal("done")
		),
		// The chain whose step is queued or reading, until the pool's word on
		// it: only that step may read or record progress, and a resume while
		// it reads waits for it to hand over.
		stepChain: v.optional(v.number()),
		// Sessions before this: newer ones are the live path's.
		until: v.number(),
		users: v.number(),
		usersDone: v.number(),
		// Users left out on resume, their steps failing past their retries.
		usersSkipped: v.optional(v.number()),
	}).index("by_state", ["state"]),

	// The memory cost ledger (#1076, ADR 0011), modelled on the AI Budget
	// component: every memory model and embedding call, in integer
	// nanodollars, tagged by user, tier (theirs at the call), feature and
	// model. Measures only; it never blocks a call. Recorded through
	// memory/costLedger.ts alone.
	//
	// The request log: one row per call, kept 90 days. `eventKey` is the
	// provider's id for the call (or one made for it), so a call recorded
	// twice counts once. Purged by wipe and account deletion.
	memory_cost_events: defineTable({
		cacheReadTokens: v.number(),
		cacheWriteTokens: v.number(),
		// Null when the model has no price in memory/costPrices.ts.
		costNanos: v.union(v.number(), v.null()),
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		eventKey: v.string(),
		feature: memoryCostFeatureValidator,
		inputTokens: v.number(),
		model: v.string(),
		outputTokens: v.number(),
		tier: v.union(v.literal("free"), v.literal("plus")),
	})
		.index("by_eventKey", ["eventKey"])
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_createdAt", ["createdAt"]),

	// One user's memory cost per UTC month, tier, feature and model: the
	// rollup that outlives the request log. Purged by wipe and account
	// deletion. `inputTokens` counts cache reads and writes too.
	memory_cost_months: defineTable({
		calls: v.number(),
		costNanos: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		feature: memoryCostFeatureValidator,
		inputTokens: v.number(),
		model: v.string(),
		month: v.string(), // "YYYY-MM", UTC
		outputTokens: v.number(),
		tier: v.union(v.literal("free"), v.literal("plus")),
	}).index("by_emotionalProfileId_and_month_and_tier_and_feature_and_model", [
		"emotionalProfileId",
		"month",
		"tier",
		"feature",
		"model",
	]),

	// Everyone's memory cost per UTC month, tier, feature and model, sharded
	// so concurrent calls don't write one row (a profile always lands in the
	// same shard). Never per person, so a wipe or deletion leaves it: the
	// money was spent.
	memory_cost_totals: defineTable({
		calls: v.number(),
		costNanos: v.number(),
		feature: memoryCostFeatureValidator,
		inputTokens: v.number(),
		model: v.string(),
		month: v.string(), // "YYYY-MM", UTC
		outputTokens: v.number(),
		shard: v.number(),
		tier: v.union(v.literal("free"), v.literal("plus")),
	}).index("by_month_and_tier_and_feature_and_model_and_shard", [
		"month",
		"tier",
		"feature",
		"model",
		"shard",
	]),

	// The do-not-record list (#1078, ADR 0012): what a user asked Xolace to
	// forget, in their own words, so extraction never learns it again. Read
	// by extraction here; written by forget (#1080, #1081). Personal data:
	// purged by the data wipe and account deletion, kept when memory is
	// turned off.
	memory_do_not_record: defineTable({
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		// The forget that wrote it (#1080), while it can still be undone:
		// undoing the forget takes the entry back. Cleared at the purge.
		forgetId: v.optional(v.id("memory_forgets")),
		// The forgotten item's sentence, when `text` is their quote of it
		// (#1080): extraction and episode rebuilds match either.
		itemText: v.optional(v.string()),
		// Their quote of the item when it is too short to be `text`
		// (`MIN_QUOTE_WORDS`): an episode rebuild cuts the sentence that holds
		// it and says what the item says (`withoutForgotten`).
		quote: v.optional(v.string()),
		// The session `quote` was said in: every sentence of it holding the
		// quote is cut, as the item may share no other word with its source.
		sessionId: v.optional(v.id("sessions")),
		text: v.string(),
	})
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_forgetId", ["forgetId"]),

	// A forget waiting out its undo window (#1080, ADR 0012): the items it
	// hides (every version of each chain, marked `forgetId`) and the
	// sessions whose episodes it rebuilds. Undo deletes it and shows them
	// again; at `purgeAt` its workflow (memory/forget.ts) hard-purges them
	// and deletes it. Personal data: drained with memory items.
	memory_forgets: defineTable({
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		itemIds: v.array(v.id("memory_items")),
		purgeAt: v.number(),
		sessionIds: v.array(v.id("sessions")),
		// What the user forgot, as the screen showed it.
		text: v.string(),
		workflowId: v.optional(vWorkflowId),
	}).index("by_emotionalProfileId_and_purgeAt", [
		"emotionalProfileId",
		"purgeAt",
	]),

	// Sessions memory items were extracted from (#1078): once per session,
	// and for a Talk, how far (`throughSeq`, its last `talk_turns.seq`), so a
	// reopened Talk is read from its new turns only.
	memory_item_extractions: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		extractedAt: v.number(),
		sessionId: v.id("sessions"),
		throughSeq: v.optional(v.number()),
	})
		.index("by_sessionId", ["sessionId"])
		.index("by_emotionalProfileId", ["emotionalProfileId"]),

	// Sessions waiting for memory item extraction (#1078), one row each,
	// claimed per user by the memory Batch Worker (memory/items.ts).
	memory_item_queue: defineTable({
		// Queued by the memory backfill (#1086): read as its cost. A live
		// finish of the same session clears it.
		backfill: v.optional(v.boolean()),
		emotionalProfileId: v.id("emotional_profiles"),
		sessionId: v.id("sessions"),
	})
		.index("by_sessionId", ["sessionId"])
		.index("by_emotionalProfileId", ["emotionalProfileId"]),

	// Memory items (#1078, ADR 0013): one sentence each about the user, with
	// the words it rests on, read only through the memory gate. A version
	// chain: a change is a new row (`version` + 1, same `chainId`) and only
	// the newest is `latest`; recall reads only the latest. Each latest item
	// is embedded beside the episodes, under `item:<id>` (memory/items.ts).
	// Purged with the session it rests on (lib/sessionCascade.ts), by turning
	// personal memory off, the data wipe and account deletion.
	memory_items: defineTable({
		// An upcoming event's follow-up asked how it went, after its day, and
		// they answered (#1107): which day of it, the answer and when. The
		// mirror, Talk and Telegram then carry the answer and don't ask again.
		// On this version only: a new version is a new telling.
		askedAfter: v.optional(eventAskedValidator),
		// The first version of the chain; absent on that first version.
		chainId: v.optional(v.id("memory_items")),
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		// An upcoming event's day, and whether it comes every year (#1084).
		event: v.optional(memoryItemEventValidator),
		// Out of every reader from then; upcoming events set it (#1084).
		expiresAt: v.optional(v.number()),
		// Forgotten (#1080): out of every reader until undone or purged.
		forgetId: v.optional(v.id("memory_forgets")),
		// 0 to 1: how much it matters to who they are.
		importance: v.number(),
		lastSeenAt: v.number(),
		// The session that last said it again (#1106), when another session
		// than the one it rests on did. Only a sighting: it never goes with
		// that session. A follow-up may ask about it as that session's.
		lastSightedIn: v.optional(v.id("sessions")),
		latest: v.boolean(),
		// When an anticipated moment comes round (#1087).
		moment: v.optional(memoryItemMomentValidator),
		origin: memoryItemOriginValidator,
		// Their own words it rests on, when they said it.
		quote: v.optional(v.string()),
		// The calendar days an anticipated moment was seen on (#1087), each
		// once and the newest few: its sightings, and how lately it came up.
		seenOn: v.optional(v.array(v.string())),
		// The session whose words it rests on, when it came from one.
		sessionId: v.optional(v.id("sessions")),
		// How many sessions it was seen in.
		sightings: v.number(),
		source: memoryItemSourceValidator,
		status: memoryItemStatusValidator,
		text: v.string(),
		// A tool's details (#1079): when to use it, the steps, how to tell.
		tool: v.optional(memoryItemToolValidator),
		type: memoryItemTypeValidator,
		// When a tool was last used (#1079): the session they said it helped
		// in. A follow-up answer credits the tool used last before it.
		usedAt: v.optional(v.number()),
		version: v.number(),
	})
		.index("by_emotionalProfileId_and_latest", ["emotionalProfileId", "latest"])
		// A user's newest items of one type: their upcoming events (#1084).
		.index("by_emotionalProfileId_and_type_and_latest", [
			"emotionalProfileId",
			"type",
			"latest",
		])
		.index("by_sessionId", ["sessionId"])
		.index("by_lastSightedIn", ["lastSightedIn"])
		.index("by_chainId", ["chainId"])
		.index("by_emotionalProfileId_and_usedAt", [
			"emotionalProfileId",
			"usedAt",
		]),

	// Outcome events (#1079, support kit hooks): a follow-up answer linked to
	// the tool item used before it, which it made weigh more (lighter) or
	// less. Written by memory/tools.ts. Personal data: purged with the
	// session the follow-up asked about or the tool rests on
	// (lib/sessionCascade.ts), by turning memory off, the data wipe and
	// account deletion (memory/items.ts).
	memory_outcome_events: defineTable({
		answer: creditedAnswerValidator,
		// The follow-up card answered.
		cardId: v.id("follow_up_cards"),
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		// The tool's weight after this answer.
		importance: v.number(),
		// The tool credited: the version that was newest then.
		itemId: v.id("memory_items"),
		// The guess a What helped? pick's credit replaced (#1109): the tool
		// it credited and the I'll do it it spent, so the pick's Undo gives
		// back that credit, not a new guess. Absent on any other credit.
		replaced: v.optional(
			v.object({
				itemId: v.id("memory_items"),
				startedCardId: v.optional(v.id("follow_up_cards")),
			})
		),
		// The session the follow-up asked about.
		sessionId: v.id("sessions"),
		// The earlier check-in whose I'll do it this credit spent (#1108),
		// given back when the credit moves to a What helped? pick (#1109).
		startedCardId: v.optional(v.id("follow_up_cards")),
		// The tool's weight before this answer (#1109), so a What helped?
		// pick can move the credit off a guessed tool. Absent on older rows,
		// whose credit stands.
		weightBefore: v.optional(v.number()),
	})
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_cardId", ["cardId"])
		.index("by_sessionId", ["sessionId"])
		.index("by_itemId", ["itemId"]),

	// Users whose memory profile waits to be rebuilt (#1083): a row is queued
	// when memory items change, and a cron claims the queue, so a user's
	// changes close together make one build off the critical path.
	memory_profile_queue: defineTable({
		// Queued by the memory backfill alone (#1086), so the build's cost is
		// the backfill's. A live change queued since clears it.
		backfill: v.optional(v.boolean()),
		emotionalProfileId: v.id("emotional_profiles"),
		queuedAt: v.number(),
	})
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_queuedAt", ["queuedAt"]),

	// The memory profile built from memory items (#1083, spec #1073): one row
	// per user, read only through the memory gate (`openMemory`). Each line
	// cites the memory items it rests on and is shown only while all of them
	// are in reach; a purge drops the lines citing what it deleted. Replaces
	// `semantic_profiles` for readers once a user has one and nothing older
	// of theirs waits for a memory backfill (`readsMemoryProfile`); that table
	// stays readable meanwhile (store-gap). Written by memory/profile.ts; deleted by
	// turning memory off, the data wipe and account deletion.
	memory_profiles: defineTable({
		// How to talk to them: the tone loop's calibration, carried over from
		// the semantic profile. Statistical, never their words.
		calibration: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		lines: v.array(profileLineValidator),
		// When the build that wrote these lines read the items: an older
		// build saving later is refused.
		readAt: v.optional(v.number()),
		// They forgot something while they had this row: their semantic
		// profile reaches no reader again, even once the forget and its
		// do-not-record entry are gone (`readsMemoryProfile`).
		semanticCut: v.optional(v.boolean()),
		// When the lines were last written.
		updatedAt: v.number(),
		// Bumped by every build.
		version: v.number(),
		// "{writer}-v{N}-{model}", as semantic_profiles.writerVersion.
		writerVersion: v.string(),
	}).index("by_emotionalProfileId", ["emotionalProfileId"]),

	// What a user chose on a monthly event's prompt (redesign "Coming back",
	// B2). No row = still waiting. One row per (profile, event), written once:
	// "read" can only become "written"; "passed" is final, so the prompt never
	// comes back. `carryUntil` is set while the prompt rides Today's reflect
	// card (7 days from the first read or write) and cleared when it expires
	// (scheduled), is used, or is let go. Private: purged by wipe and account
	// deletion.
	monthly_event_states: defineTable({
		carryUntil: v.optional(v.number()),
		choice: v.union(
			v.literal("read"),
			v.literal("passed"),
			v.literal("written")
		),
		chosenAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		eventId: v.id("monthlyEvents"),
	})
		.index("by_emotionalProfileId_and_eventId", [
			"emotionalProfileId",
			"eventId",
		])
		.index("by_emotionalProfileId_and_carryUntil", [
			"emotionalProfileId",
			"carryUntil",
		]),

	// ===========================================================
	// 17. MONTHLY EVENTS ("Moments" layer — Phase 1)
	// ===========================================================
	//
	// Team-managed awareness events shown once per user per event.
	// Seed of the "Moments" infrastructure layer.
	// Dates are local calendar days: `getActive` leaves the filtering to the
	// client; `monthlyEvents/prompt.getWaiting` takes the client's local day.
	//
	monthlyEvents: defineTable({
		body: v.string(),

		// Optional CTA — only shown when both fields are present.
		ctaLabel: v.optional(v.string()),
		// Validated client-side against CTA_ROUTE_ALLOWLIST before router.push.
		ctaRoute: v.optional(v.string()),

		// Who last saved it from the admin, and when. Unset on seeded rows.
		editedBy: v.optional(v.string()),
		endDate: v.string(),

		// Uploaded from the admin to Convex file storage. Wins over `imageUrl`:
		// `getActive` resolves it into `imageUrl`, so shipped apps keep working.
		imageStorageId: v.optional(v.id("_storage")),

		// Optional: CDN or Expo asset URL. Recommended: 686×360px ≤200KB.
		imageUrl: v.optional(v.string()),

		// Optional: https URL to a full article (e.g. blog post). Shown as an
		// external-link button in the sheet header when present.
		linkUrl: v.optional(v.string()),

		// 1 = highest priority. Used when multiple events are active simultaneously.
		priority: v.number(),

		// Optional: injected as the reflect session prompt after dismiss.
		sessionPrompt: v.optional(v.string()),
		// Immutable identifier. Never rename post-publish — used as
		// the key in client-side seen tracking.
		slug: v.string(),

		// ISO "YYYY-MM-DD" — client filters using local timezone string comparison.
		startDate: v.string(),

		title: v.string(),
		updatedAt: v.optional(v.number()),
	})
		.index("by_slug", ["slug"])
		.index("by_priority", ["priority", "startDate"])
		// The app's reads take the latest-ending events, so ended ones drop out
		// without the server reading the clock (B2).
		.index("by_endDate", ["endDate"]),

	// ===========================================================
	// 10. NOTIFICATION LOG
	// ===========================================================
	//
	// Tracks every notification sent.
	// - Don't spam: check before sending.
	// - Analytics: which types drive re-engagement?
	//
	notification_log: defineTable({
		// AI-generated, contextual notification text.
		content: v.string(),
		createdAt: v.number(),

		// Delivery status.
		delivered: v.boolean(),
		emotionalProfileId: v.id("emotional_profiles"),

		// How the content was produced (for debugging + future analytics).
		generatedBy: v.optional(
			v.union(
				v.literal("haiku_personalized"),
				v.literal("template_cold_start"),
				v.literal("template_fallback")
			)
		),

		// Feedback-loop answer from the "What landed?" card.
		landed: v.optional(
			v.union(
				v.literal("felt_right"),
				v.literal("too_much"),
				v.literal("not_enough")
			)
		),

		// The outreach this push delivered (ADR 0001). Absent on rows written
		// before the outreach layer.
		outreachId: v.optional(v.id("outreach")),

		// Whether session/pattern data was available at generation time.
		patternContextUsed: v.optional(v.boolean()),

		// Which Reach variant produced this notification.
		reachUsed: v.optional(
			v.union(v.literal("warm"), v.literal("direct"), v.literal("quiet"))
		),

		// Did the user open the app within 24 hours?
		resultedInSession: v.optional(v.boolean()),

		scheduledFor: v.number(),
		sentAt: v.optional(v.number()),

		// If suppressed before delivery, why.
		suppressedReason: v.optional(
			v.union(
				v.literal("rate_limit"), // Too many recent nudges
				v.literal("user_inactive"), // User hasn't opened app in 30+ days
				v.literal("escalation_active") // Active escalation event, don't nudge
			)
		),

		// Why the AI decided to nudge now.
		// Internal, for model evaluation.
		triggerReason: v.string(),

		type: v.union(
			v.literal("gentle_return"), // "It's been a while..."
			v.literal("pattern_nudge"), // "Sunday evening..."
			v.literal("milestone"), // "30 days of showing up"
			v.literal("affirmation"), // "Being tired doesn't mean you're failing."
			v.literal("follow_up"), // Follow-up nudge for a specific unresolved session.
			// Kindling is ready (docs/paths-v1.md §10). Deliberately not a
			// `reachUsed` value — kindling is its own notification type, not a
			// Reach variant, and always sends in one voice.
			v.literal("kindling_ready"),
			// Streak hit 7/30/100/every 100 (#439). Template copy, own rate bucket.
			// No longer sent: badge pushes replaced it (#700). Old rows keep it.
			v.literal("streak_milestone"),
			// A domain unlocked and the beat went unseen (#523). Generic text,
			// never the domain; own weekly bucket.
			v.literal("domain_unlock"),
			// Badges earned and the unlock moment went unseen (#700). Names the
			// badge, never sparks; own daily bucket.
			v.literal("achievement"),
			// Today's quote, at the person's chosen time (B19). A curated quote's
			// opening words; a personalised one's never leave the app.
			v.literal("daily_quote")
		),
	})
		// Check: have we already nudged this user recently?
		.index("by_profile", ["emotionalProfileId", "sentAt"])

		// Analytics: which notification types work?
		.index("by_type", ["type", "resultedInSession"])

		// Delivery queue: what needs to be sent?
		.index("by_schedule", ["delivered", "scheduledFor"])

		// Per-user Reach effectiveness queries (Phase 2 learning layer).
		.index("by_profile_and_reach", ["emotionalProfileId", "reachUsed"]),

	// ===========================================================
	// OUTREACH (#760, #763)
	// ===========================================================
	//
	// One row per `outreach.enqueue` call: the record of everything Xolace
	// sends a user outside the app, suppressions included. `notification_log`
	// stays as push's compatibility record only (ADR 0001).
	//
	outreach: defineTable({
		answeredAt: v.optional(v.number()),
		content: outreachContentValidator,
		createdAt: v.number(),
		dedupeKey: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		followUpId: v.optional(v.id("follow_up_cards")),
		intent: outreachIntentValidator,
		// A missed-beat push's in-app moment; absent on rows before it.
		moment: v.optional(outreachMomentValidator),
		outcome: outreachOutcomeValidator,
		provenance: outreachProvenanceValidator,
		resultedInSession: v.optional(v.boolean()),
		// Quiet-window deferral: delivery runs at this time.
		sendAt: v.optional(v.number()),
		suppressedReason: v.optional(suppressedReasonValidator),
		tier: v.optional(followUpTierValidator),
		variants: v.optional(outreachVariantsValidator),
	})
		.index("by_dedupe", ["dedupeKey"])
		.index("by_profile_created", ["emotionalProfileId", "createdAt"])
		.index("by_follow_up", ["followUpId"]),

	// A channel's config: the kill switch and its plan. A missing row means
	// the coded default (convex/outreach/channels.ts). Written only by
	// convex/admin/outreachChannels.ts.
	outreach_channels: defineTable({
		channel: outreachChannelValidator,
		enabled: v.boolean(),
		plan: channelPlanValidator,
		updatedAt: v.number(),
		updatedBy: v.optional(v.string()),
	}).index("by_channel", ["channel"]),

	// One attempt to land an outreach on one channel.
	outreach_deliveries: defineTable({
		attempts: v.number(),
		channel: outreachChannelValidator,
		/**
		 * Telegram: this message is a live check-in (its buttons still work).
		 * Cleared, never set false, when it collapses (#768).
		 */
		checkInOpen: v.optional(v.literal(true)),
		/** Telegram: when the check-in was edited to its neutral line (#768). */
		collapsedAt: v.optional(v.number()),
		createdAt: v.number(),
		// The ChannelError kind and a provider code; never raw provider text.
		error: v.optional(
			v.object({
				code: v.optional(v.string()),
				kind: channelErrorKindValidator,
			})
		),
		finishedAt: v.optional(v.number()),
		isFallback: v.boolean(),
		// Push: the compatibility row this delivery wrote.
		notificationLogId: v.optional(v.id("notification_log")),
		outreachId: v.id("outreach"),
		providerChatId: v.optional(v.string()),
		providerMessageId: v.optional(v.string()),
		/**
		 * Email: Resend's own id for the email, copied from the first webhook
		 * event. Outlives the component's copy, so a late bounce or complaint
		 * still finds its delivery. An opaque id, never an address (ADR 0004).
		 */
		resendEmailId: v.optional(v.string()),
		/** Telegram: when "What was this about?" added the card text (#768). */
		revealedAt: v.optional(v.number()),
		sentAt: v.optional(v.number()),
		status: deliveryStatusValidator,
		// The workpool item carrying it, so a reroute can cancel it.
		workId: v.optional(v.string()),
	})
		.index("by_outreach", ["outreachId"])
		// An email's id in the Resend component, to find its delivery when
		// a bounce or complaint comes in (#916).
		.index("by_channel_provider_message", ["channel", "providerMessageId"])
		// Resend's id for an email, for an event that arrives after the
		// component's daily cleanup deleted its copy.
		.index("by_channel_resend_email", ["channel", "resendEmailId"])
		// A chat's live check-ins, to collapse them when its link ends (#768).
		.index("by_chat_check_in", ["providerChatId", "checkInOpen"]),

	path_steps: defineTable({
		actionType: v.string(), // catalog key
		// Music twigs only (#1010): no track in the topic reached
		// SIMILARITY_FLOOR.track after the not-twice rule, so Kindling may
		// offer to make a piece for it. Absent on a close match and on rows
		// from before it.
		looseMatch: v.optional(v.boolean()),
		// With `looseMatch` (#1011): how close the topic's best track came,
		// when the search ran (below SIMILARITY_FLOOR.track). The offer's
		// analytics read it to tune the floor; never shown.
		looseScore: v.optional(v.number()),
		order: v.number(), // model's suggested sequence, 1-based
		params: v.any(), // binding output: { slug } | exerciseId | xolacerRef
		pathId: v.id("paths"),
		// The piece the maker had made for this twig (#1010), set on generate.
		// One per twig. It may dangle: a deleted piece leaves the twig on its
		// track and offering nothing again.
		pieceId: v.optional(v.id("pieces")),
		state: v.union(
			v.literal("pending"),
			v.literal("done"),
			v.literal("skipped")
		),
		why: v.string(),
		why_: v.optional(v.string()), // (reserved) tuning notes
	}).index("by_path", ["pathId"]),

	// ===========================================================
	// KINDLING — paths + path_steps (#330, docs/paths-v1.md §7)
	// ===========================================================
	//
	// A kindling (`paths` row) is the Plus-only bundle of 2-3 twigs
	// (`path_steps`) generated in the background after a qualifying session.
	// Unrelated to the free post-mirror "next step" (`session.pathChosen`,
	// `completePath`) — ADR 0008. Both tables are in SESSION_CASCADE_TABLES:
	// `paths` carries the sessionId directly, `path_steps` transitively via
	// `pathId`.
	//
	paths: defineTable({
		completionTokens: v.optional(v.number()),
		emotionalProfileId: v.id("emotional_profiles"),
		emotionalProfileVersionId: v.optional(v.id("semantic_profiles")), // profile version in context
		generatedAt: v.number(),
		model: v.string(),
		modelVersion: v.string(),
		// Generation refs for eval (§2.2) — cheap to capture off the response.
		promptTokens: v.optional(v.number()),
		sessionId: v.id("sessions"), // the session that generated it
		// One `active` per profile; a new kindling flips the previous one to
		// `replaced` (archived, never deleted).
		status: v.union(
			v.literal("active"),
			v.literal("replaced"),
			v.literal("dismissed"),
			v.literal("completed")
		),
	})
		.index("by_profile_and_status", ["emotionalProfileId", "status"])
		.index("by_session", ["sessionId"])
		// Kindling history (#565): a profile's recent kindlings, any status.
		.index("by_emotionalProfileId_and_generatedAt", [
			"emotionalProfileId",
			"generatedAt",
		]),

	// Failed pieces per UTC day by kind (#1004), for staff's failures by
	// kind: counted when a piece fails, on the day it failed. Counts only:
	// never the maker or the piece.
	piece_failure_days: defineTable({
		count: v.number(),
		day: v.string(), // "YYYY-MM-DD", UTC
		kind: pieceFailureValidator,
	}).index("by_day_and_kind", ["day", "kind"]),

	// Requested seconds of pieces held or charged per UTC month (#1003), for
	// the monthly ceiling: added when a piece is held, given back when it
	// fails or is refused, under the month it was asked for. One row a month,
	// so every generate reads it and two taps at the ceiling can't both pass.
	piece_months: defineTable({
		month: v.string(), // "YYYY-MM", UTC
		seconds: v.number(),
	}).index("by_month", ["month"]),

	// Refused words per UTC day by kind (#999), for staff's refusal counts
	// (#1004). Counts only: never the words, the maker or the piece.
	piece_refusal_days: defineTable({
		count: v.number(),
		day: v.string(),
		kind: pieceRefusalKindValidator,
	}).index("by_day_and_kind", ["day", "kind"]),

	// Ready pieces a maker deleted on the local day they were made (#1007),
	// still counted toward that day's ten: deleting a piece never frees a
	// slot. One row per maker, for the last day they deleted one.
	piece_removals: defineTable({
		count: v.number(),
		day: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
	}).index("by_emotionalProfileId", ["emotionalProfileId"]),

	// Staff's settings for Make (#1003): the switch that pauses it for
	// everyone, and the monthly ceiling in minutes. One row each, absent
	// until an admin first sets it (the coded default holds till then), with
	// who set it last (their Clerk user id) and when.
	piece_settings: defineTable(
		v.union(
			v.object({
				key: v.literal("make"),
				on: v.boolean(),
				updatedAt: v.number(),
				updatedBy: v.string(),
			}),
			v.object({
				key: v.literal("ceiling"),
				minutes: v.number(),
				updatedAt: v.number(),
				updatedBy: v.string(),
			})
		)
	).index("by_key", ["key"]),

	// Pieces made per UTC day and tier (#1004), for staff's piece usage:
	// added to as each piece is charged, on the day it became ready, under
	// the maker's tier then. Totals only: never the maker or the piece.
	piece_usage_days: defineTable({
		// Credits charged: the price, or a short piece's share of it.
		credits: v.number(),
		day: v.string(), // "YYYY-MM-DD", UTC
		// How long the pieces came back, in ms.
		madeMs: v.number(),
		pieces: v.number(),
		// The lengths the makers chose, in s: what ElevenLabs bills.
		requestedSeconds: v.number(),
		tier: v.union(v.literal("free"), v.literal("plus")),
	}).index("by_day_and_tier", ["day", "tier"]),

	// A piece: music Xolace made for its maker, who alone hears it (#997, ADR
	// 0008). Never a row in `audio_tracks`, and no catalogue reader sees it.
	// Kept until its maker deletes it or their account; what a piece keeps is
	// what a library track would be built from (#985).
	pieces: defineTable({
		// The MP3 exactly as ElevenLabs sent it, in R2 under `piece/<id>/`.
		audioKey: v.optional(v.string()),
		c2pa: v.optional(v.boolean()),
		// The composition plan used, as ElevenLabs returned it (JSON): its
		// shape is theirs and changes by model.
		compositionPlan: v.optional(v.string()),
		// What the maker asked for: their words (trimmed), instrumental, and
		// the length chosen (30, 60, 120 or 180 s).
		description: v.string(),
		durationMs: v.optional(v.number()),
		// The maker.
		emotionalProfileId: v.id("emotional_profiles"),
		failedAt: v.optional(v.number()),
		// Why it failed (#998); kept until the failed row goes (✕, "Use
		// these words" or 7 days).
		failure: v.optional(pieceFailureValidator),
		generatedAt: v.optional(v.number()),
		// The open credit hold, until it is completed or released (the hold
		// row is deleted then; the ledger keeps `piece:<id>`).
		holdId: v.optional(v.id("credit_holds")),
		instrumental: v.boolean(),
		lengthS: v.number(),
		// The maker's lyrics (trimmed) as sent on generate (#1000), or none
		// for an instrumental: theirs or a draft they kept.
		lyrics: v.optional(v.string()),
		// The earlier piece "Make again" started this one from (#1007),
		// shown nowhere in v1. It may dangle once that piece is deleted.
		madeFrom: v.optional(v.id("pieces")),
		makingAt: v.optional(v.number()),
		// Provenance.
		modelId: v.string(),
		// Where it was started: the Make tab, or a Kindling twig's offer
		// (#1010), which also links `twigId`.
		origin: pieceOriginValidator,
		// The card's waveform: 60 numbers, 0–1, as `audio_tracks.peaks`.
		peaks: v.optional(v.array(v.number())),
		// When its maker first played it (#1005): until then a ready piece
		// shows "New".
		playedAt: v.optional(v.number()),
		// The price shown and held, in credits; charged whole once ready, or
		// the share delivered when the piece came back over a second short.
		price: v.number(),
		providerRequestId: v.optional(v.string()),
		readyAt: v.optional(v.number()),
		// ElevenLabs turned the words away after the hold (#999): the hold is
		// back, and the card shows why (and its suggestion, if one came)
		// until Use this, Edit mine, ✕ or 7 days.
		refusal: v.optional(pieceRefusalValidator),
		refusedAt: v.optional(v.number()),
		// The maker's own title (#1007), shown in place of `title`, which
		// stays as ElevenLabs returned it.
		renamedTitle: v.optional(v.string()),
		requestedAt: v.number(),
		// The client's id for one generate tap: a second send of it makes
		// nothing more.
		requestId: v.string(),
		// The maker's section plan as sent on generate (#1001), if they shaped
		// one: its lines are the lyrics above. `compositionPlan` is what
		// ElevenLabs composed from it.
		sections: v.optional(pieceSectionsValidator),
		// When its maker first opened Your pieces or the thread after it was
		// ready, failed or refused (#1005): until then the Make tab has a dot.
		seenAt: v.optional(v.number()),
		sha256: v.optional(v.string()),
		songMetadata: v.optional(songMetadataValidator),
		// waiting → making → ready, or failed, or refused by ElevenLabs.
		state: v.union(
			v.literal("waiting"),
			v.literal("making"),
			v.literal("ready"),
			v.literal("failed"),
			v.literal("refused")
		),
		// What ElevenLabs returned. The title is theirs, or the description's
		// first words when none came back.
		title: v.optional(v.string()),
		// The Kindling twig it was made for (#1010), with origin "kindling".
		// It may dangle once the kindling's session is deleted: the piece
		// outlives both.
		twigId: v.optional(v.id("path_steps")),
		// Each sung word's timing (#1000), for the player's lyrics; only a
		// piece with lyrics has them.
		wordTimestamps: v.optional(v.array(wordTimestampValidator)),
	})
		.index("by_emotionalProfileId_and_requestedAt", [
			"emotionalProfileId",
			"requestedAt",
		])
		.index("by_emotionalProfileId_and_state", ["emotionalProfileId", "state"])
		.index("by_emotionalProfileId_and_requestId", [
			"emotionalProfileId",
			"requestId",
		])
		// The queue (#1002): the pieces making now, and those waiting, oldest
		// first; the sweep reads both by when they started or were asked for.
		.index("by_state_and_makingAt", ["state", "makingAt"])
		.index("by_state_and_requestedAt", ["state", "requestedAt"]),

	// ===========================================================
	// 3. PREFERENCES
	// ===========================================================
	//
	// Configuration. How the user wants the system to behave.
	// Separated from emotional_profiles because:
	// - Profiles update on session completion (system-driven)
	// - Preferences update on explicit user action (user-driven)
	// - Different access patterns, different update frequencies
	//
	// One document per emotional profile. 1:1 relationship.
	//
	preferences: defineTable({
		avatarId: v.optional(v.string()),

		// Selected color palette (e.g. "default", "lavender", "mint", "sky").
		// Stored separately from light/dark mode so both can change independently.
		colorTheme: v.optional(v.string()),

		// --- Privacy ---

		// Pre-select "share anonymously" at session end.
		// User still sees the distilled text and can untoggle.
		contributeByDefault: v.boolean(),

		// The device's region (ISO 3166-1 alpha-2), sent by the app on open: picks
		// the crisis and support resources the safeguard shows. Absent = unknown.
		country: v.optional(v.string()),

		// How long to keep session data before auto-purge.
		// "indefinite" is default. Gives users explicit control.
		dataRetentionPreference: dataRetentionPreferenceValidator,

		// Profile identity fields (added for profile screen v1).
		// displayName: warm auto-generated default (nature/light vocabulary), user-editable. Max 30 chars.
		// avatarId: key into the defined totem set. Defaults to "default". Change flow is Wave 2.
		displayName: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),

		// Explore's "Pick up where you left off" cards taken off with "Remove
		// from here" (redesign B7), newest last, at most
		// `MAX_HIDDEN_CONTINUE`. `hiddenAt` lets Continue show a card again
		// once the person goes back to it after hiding it, if it chooses to.
		exploreHiddenContinue: v.optional(v.array(exploreHiddenContinueValidator)),
		// "Don't use my sessions here": false = Explore suggests nothing from
		// their sessions ("Because you named…"). Undefined = true. A privacy
		// promise: any server-side Explore personalisation (B6's
		// `browse.forYou`) must read it and must not use their sessions, or
		// anything derived from them, when it's false.
		exploreUsesSessions: v.optional(v.boolean()),

		// You cards taken off the profile in Settings › Appearance (redesign
		// B7). Undefined = none hidden. Display only: nothing else changes.
		hiddenProfileCards: v.optional(v.array(profileCardValidator)),

		// Lantern "Reading as…" (#409): audience facet slugs the reader chose.
		// Undefined = never answered (the home shows the one-time card); [] =
		// dismissed, which is an answer — For you then reads the Understanding alone.
		libraryAudiences: v.optional(v.array(v.string())),

		// --- AI Calibration ---

		// How the mirror speaks to this user.
		// "poetic" = metaphor-rich, soft, evocative
		// "gentle" = warm, simple, nurturing
		// "direct" = clear, less flourish, gets to the point
		// "adaptive" = AI reads the room (default)
		//
		// Learned over time from confirmation patterns and
		// adjustable in settings.
		mirrorTone: v.union(
			v.literal("poetic"),
			v.literal("gentle"),
			v.literal("direct"),
			v.literal("adaptive"),
			v.literal("witnessed")
		),

		// Tri-state motion preference (system | reduced | full), resolved against
		// the OS reduce-motion flag at read time. This is the source of truth going
		// forward — undefined on rows written before it shipped.
		motionPreference: v.optional(motionPreferenceValidator),

		// --- Notifications ---
		// All default false. Permission requested after 3rd session.
		notifications: v.object({
			// Badge pushes (#700). Optional; absent follows `milestone` — see
			// `achievementPushAllowed` (convex/achievements/push.ts).
			achievement: v.optional(v.boolean()),
			// Which channel the outreach layer tries first, then next. Absent
			// means [push]. Written only on linking or "Try this first".
			channelOrder: v.optional(v.array(outreachChannelValidator)),
			// Xolacer chat: requests, accepts, declines, messages. Optional because
			// every row written before it existed has to keep working, and absent
			// means enabled — see `chatNotificationsAllowed`. One toggle for the
			// whole feature; nobody wants to mute "accepted" but keep "new message".
			chat: v.optional(v.boolean()),
			// The daily quote push (B19) and its time. Absent = never chosen,
			// which is off. Written only through `updateNotificationPrefs`, which
			// keeps `daily_quote_pushes` in step. Supersedes
			// `quotes.notificationEnabled` / `notificationTime`.
			dailyQuote: v.optional(dailyQuoteSettingValidator),
			enabled: v.boolean(),
			gentleReturn: v.boolean(), // "It's been a while..."
			// The giver's push when their gift is claimed (#1032). Optional;
			// absent means on, like `letters`.
			gifts: v.optional(v.boolean()),
			// Letter pushes: one reached you, yours was received or acknowledged.
			// Optional; absent means on, like `chat`.
			letters: v.optional(v.boolean()),
			milestone: v.boolean(), // "30 days of showing up"
			patternNudge: v.boolean(), // "Sunday evening..."
			// A piece the user made is ready, or didn't come through (#1005).
			// Optional; absent means on, like `letters`. Ignores quiet hours.
			pieces: v.optional(v.boolean()),
			// Quiet Window: suppress notifications outside these local hours (0–23).
			quietWindow: v.optional(
				v.object({
					dontReachAfter: v.number(),
					dontReachBefore: v.number(),
				})
			),
			// Reach preset: how the AI sounds when it reaches out.
			// Defaults to "warm" on first enable. User-adjustable in Settings.
			reach: v.optional(
				v.union(v.literal("warm"), v.literal("direct"), v.literal("quiet"))
			),
			// Streak milestones (#439). DEPRECATED(remove-after: data): no longer
			// read; badge pushes replaced the streak-milestone push (#700), and
			// `achievement` governs those. See DEPRECATIONS.md.
			streakMilestone: v.optional(v.boolean()),
			// IANA timezone captured client-side so the server can gate by local hour.
			timezone: v.optional(v.string()),
		}),

		// Personal memory (Cognition Layer §1.1b). On by default (undefined =
		// true). Off = new sessions embed metadata-only into episodic memory —
		// no raw text, no mirror text. Converts disclosure into agency.
		personalMemoryEnabled: v.optional(v.boolean()),
		// Bumped on every turn of personal memory off or on (#1075; absent = 0).
		// A memory write captures it when it reads and is dropped if it moved,
		// so a pass that read before an off can't write back after an on.
		personalMemoryGeneration: v.optional(v.number()),
		// When personal memory was last turned back on after being off (#1075).
		// Sessions from before it are remembered as metadata only: turning
		// memory back on starts fresh, it doesn't restore the words it purged.
		personalMemoryResumedAt: v.optional(v.number()),

		// --- Input ---

		// Default input mode. "text" for MVP.
		// "voice" becomes available in Phase 2.
		preferredInputType: v.union(v.literal("text"), v.literal("voice")),

		// What the companion calls them when it isn't their displayName (#602):
		// private, never shown to other Xolacers. Cleared by a data wipe.
		preferredName: v.optional(v.string()),

		// The background behind the daily quote (redesign B7): a key in
		// `quote_backgrounds` (B18). Undefined = Poster. Kept apart from `quotes`, whose presence opts the account into
		// the nightly generator and whose `themes` are content slugs.
		quoteBackground: v.optional(quoteBackgroundValidator),

		// Daily Quotes feature preferences.
		// Undefined until the user first visits the quotes screen.
		// Nightly cron only processes users where this is defined OR
		// they have at least 1 session in the last 30 days.
		quotes: v.optional(
			v.object({
				// Whether the user opted into the old on-device daily quote
				// reminders. DEPRECATED(remove-after: app >= the first build that
				// adopts them into `notifications.dailyQuote`, B19): read once, by
				// `dailyQuotes/pushSettings.adoptLegacyReminders`. See DEPRECATIONS.md.
				notificationEnabled: v.boolean(),
				// "morning" | "afternoon" | "evening" | "none". Deprecated with
				// `notificationEnabled`.
				notificationTime: v.optional(v.string()),
				// IDs of curated quotes already shown — avoids repeats for 6+ months.
				shownQuoteIds: v.array(v.id("quotes")),
				// 2-4 theme slugs selected during preference setup.
				themes: v.array(v.string()),
			})
		),
		// DEPRECATED(remove-after: app >= min-supported-version-that-writes
		// motionPreference): back-compat boolean mirror of motionPreference. Old
		// shipped UIs still read/write this, so the mutation keeps the two fields in
		// sync. Resolver precedence: motionPreference ?? (reducedMotion ? "reduced"
		// : "system"). Delete once no store-published client references it.
		reducedMotion: v.boolean(),

		// Set-once signal that this user cares about register: they changed how the
		// mirror speaks, or reached for a tone they don't have. Read only at
		// pitch-selection time — it swaps a proactive Plus offer's copy variant and
		// never triggers one (#220 rule 6). Never cleared: later picking the
		// default back doesn't unlearn that they noticed.
		registerComplaint: v.optional(v.boolean()),

		// Name the user chose for their processing space. Undefined = unnamed.
		// Passed to the articulator so identity questions ("who are you / what
		// model are you") resolve to the user's chosen name rather than exposing
		// the underlying provider.
		spaceName: v.optional(v.string()),

		// True once the naming dialog has been shown and the user tapped "Not now".
		// Prevents re-prompting; settings entry is the only other path.
		spaceNamePromptDismissed: v.optional(v.boolean()),
		talkDirectness: v.optional(talkDirectnessValidator),
		// The companion's look, by preset name (unset = Xolace), and the talk view
		// they last chose (unset = the transcript).
		talkLook: v.optional(talkLookValidator),
		// Set once they answer, or their first talk with words in it closes:
		// the companion asks their name in one talk only.
		talkNameAsked: v.optional(v.boolean()),
		talkPace: v.optional(talkPaceValidator),
		talkView: v.optional(talkViewValidator),
		// How the companion speaks in a talk (#603): its voice (unset = their
		// mirror voice, else Vesper), pace and directness (unset = in between).
		// Read at talk start and fixed for the talk.
		talkVoice: v.optional(voiceSlugValidator),

		// --- Display ---

		theme: v.union(v.literal("light"), v.literal("dark"), v.literal("system")),

		// Plus-only TTS voice override. Undefined = default (tone-mapped mirror
		// voice, Witnessed vent voice). Slug into VOICE_CATALOG, never a raw
		// ElevenLabs id. Premium is re-checked at generation time, so a lapsed
		// subscription silently falls back without wiping the choice.
		voice: v.optional(voiceSlugValidator),
	})
		.index("by_profile", ["emotionalProfileId"])
		.index("by_retention", ["dataRetentionPreference"]),

	// ===========================================================
	// 18. PRODUCT FEEDBACK (shake-summoned feedback tray)
	// ===========================================================
	//
	// Beta product feedback — bug reports and ideas. Deliberately
	// SEPARATE from the emotional `feedback` table: that table is
	// welded to the reflection loop (mirror_miss / gave_up / mood),
	// and mixing product feedback in would pollute the longitudinal
	// emotional dataset. Different domain, different table.
	//
	product_feedback: defineTable({
		// Submission context — helps triage without touching content.
		context: v.object({
			appVersion: v.string(), // from expo-constants
			// Native build number, OTA update id and EAS channel (#1066). Absent
			// on rows from builds before them.
			buildNumber: v.optional(v.string()),
			channel: v.optional(v.string()),
			platform: v.string(), // process.env.EXPO_OS
			route: v.string(), // pathname at submit time
			themeName: v.string(), // active color theme id
			updateId: v.optional(v.string()),
		}),
		// The thread the concern came from, when it came from one. Absent when the
		// report was raised from a profile rather than inside a conversation.
		conversationId: v.optional(v.id("xolacer_conversations")),
		createdAt: v.number(),
		// Server-derived owner scope (never accepted from client).
		// Optional ONLY because account deletion anonymizes in place: the owner
		// link is stripped and the row is retained. Always set on insert.
		emotionalProfileId: v.optional(v.id("emotional_profiles")),
		// "concern" is a safety report about a person, not a product complaint —
		// same table, but its own rate-limit bucket and its own moderation inbox
		// filter. "flag" is the lighter sibling: one message, pointed at from the
		// thread, unbudgeted, with `text` empty and `messageId` set. Both land in
		// Stream's moderation queue too. Only these two carry the fields below.
		// "general" is Settings' old "Send feedback" (#1068), shown as "Other";
		// clients can't submit it.
		kind: v.union(
			v.literal("bug"),
			v.literal("idea"),
			v.literal("concern"),
			v.literal("flag"),
			v.literal("general")
		),
		// Whether the sender said yes to "May we email you about this?" (#1066).
		// Absent reads as no. The address is never stored: admin reads it from
		// Clerk when the item is opened.
		mayContact: v.optional(v.boolean()),
		// The Stream message a "flag" points at. The content itself is never
		// copied here — the dashboard has it, keyed by this id.
		messageId: v.optional(v.string()),
		// Staff's last reopen (#1066): when, and which admin (Clerk user id).
		reopenedAt: v.optional(v.number()),
		reopenedBy: v.optional(v.string()),
		// Staff's last resolve (#1066): when, and which admin (Clerk user id).
		// Kept after a reopen, as the last resolution.
		resolvedAt: v.optional(v.number()),
		resolvedBy: v.optional(v.string()),
		// Absent on rows from before #1066 and reads as "new".
		status: v.optional(v.union(v.literal("new"), v.literal("resolved"))),
		// Who the concern is about. Profile id ONLY — a display name is never
		// persisted, for the same reason the conversation roster matches on
		// profile id: names repeat and change, so a stored name is a stale label
		// on a moderation record.
		subjectProfileId: v.optional(v.id("emotional_profiles")),
		// 1..1000 chars, trimmed + validated server-side ("" for a flag).
		// RETAINED past account deletion by policy (see CONTEXT.md "Feedback
		// retention"). Treat as potentially identifying: a bug report can name
		// a person or place. Never surface it in anything user-facing.
		text: v.string(),
	})
		.index("by_profile_and_created", ["emotionalProfileId", "createdAt"])
		// Admin's list (#1066), newest first, merged across statuses (a missing
		// status is its own key, and reads as "new").
		.index("by_status_and_created", ["status", "createdAt"])
		.index("by_kind_and_status_and_created", ["kind", "status", "createdAt"]),

	// ===========================================================
	// 10b. PUSH DEVICES
	// ===========================================================
	//
	// One row per device holding a live Expo token for a profile.
	//
	// The push component stores exactly one token per recipient key, so keying
	// it by profile id made the last device to register replace every other. The
	// registry exists so each device gets its own recipient key (this
	// row's id) and dispatch can fan out to all of them.
	//
	// The Expo token is the device key — it is already stable per device,
	// so no generated device id is stored. `by_token` is what enforces single
	// ownership: registering a token held by another profile evicts the prior
	// holder, so a reinstalled or handed-down device cannot inherit someone
	// else's notifications.
	//
	// No `platform` field (sound and channel id are chosen per notification type
	// and both are always sent) and no `timezone` field (quiet windows are
	// evaluated at the trigger, profile-globally, never per device).
	//
	// Rows die two ways, both in `convex/lib/pushDevices.ts`: the component
	// reports `unable_to_deliver` for the recipient (five consecutive Expo
	// rejections — Expo's receipts are unreachable behind the component, see
	// docs/adr/0001-no-expo-receipts.md), or `lastRegisteredAt` passes 180 days.
	// The clock is what reaps a rotation orphan, which is never sent to
	// successfully but is never sent to at all either.
	//
	push_devices: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		expoPushToken: v.string(),
		// Last time this device's component notification history was seen in a
		// prunable shape, and what that shape was. The component stores no
		// per-state timestamp, so an unchanged fingerprint across the settle window
		// is the only evidence that nothing is still writing to those rows — see
		// `decidePushHistoryPrune`.
		historyWatch: v.optional(
			v.object({ fingerprint: v.string(), since: v.number() })
		),
		lastRegisteredAt: v.number(),
	})
		// Fan-out: every device for a profile, most recently registered
		// first. The ordering matters because token rotation leaves orphan rows
		// behind (see above) — read descending and the bounded read can never
		// return only orphans while the live device sits outside the window.
		.index("by_profile", ["emotionalProfileId", "lastRegisteredAt"])
		// Single ownership: who currently holds this token.
		.index("by_token", ["expoPushToken"]),

	// The daily quote's backgrounds (B18), ordered as the Background sheet
	// shows them. Stills carry no media: the app maps their key to a bundled
	// image (or draws Poster and Night in code) and skips keys it doesn't know.
	// A loop's video, first-frame poster and ambient sound are hosted here, put
	// by scripts/quote-backgrounds/upload.ts. `plus` is the tier, so a
	// background moves between free and Xolace+ without a release.
	quote_backgrounds: defineTable({
		active: v.boolean(),
		audio: v.optional(quoteBackgroundFileValidator),
		ink: quoteBackgroundInkValidator,
		key: v.string(),
		kind: quoteBackgroundKindValidator,
		name: v.string(),
		order: v.number(),
		plus: v.boolean(),
		poster: v.optional(quoteBackgroundFileValidator),
		updatedAt: v.number(),
		video: v.optional(quoteBackgroundFileValidator),
	})
		.index("by_key", ["key"])
		.index("by_active_and_order", ["active", "order"]),

	// One row per theme a `quotes` row carries, so the nightly curated pick
	// (quotes.pickCuratedQuote) reads the quotes of a few themes instead of the
	// whole library for every person. Written with the quote by `quotes.seed`;
	// `migrations:backfillQuoteThemes` fills it for older rows.
	quote_themes: defineTable({
		quoteId: v.id("quotes"),
		theme: v.string(),
	})
		.index("by_theme", ["theme"])
		.index("by_quoteId", ["quoteId"]),

	// ===========================================================
	// 13. QUOTES LIBRARY
	// ===========================================================
	//
	// Curated quote library. Authored content, not user-generated.
	// 180+ quotes at launch. Themed with 1-2 slugs each.
	// Each quote is tagged so the nightly cron can serve
	// preference-matching content.
	//
	quotes: defineTable({
		language: v.optional(v.string()),
		// Optional source credit (author name). Not displayed in sharing card.
		source: v.optional(v.string()),
		text: v.string(),
		// Theme slugs: "resilience", "self-compassion", "relationships",
		// "grief-and-loss", "change", "anxiety", "identity", "loneliness"
		themes: v.array(v.string()),
		// Plate above the quote on the poster. Permanently optional (#310) — a
		// titleless row renders with the plate omitted.
		title: v.optional(v.string()),
	})
		.index("by_theme_0", ["themes"])
		.searchIndex("search_text", { searchField: "text" }),

	// Scratch for migrations:tagReflectionAuthors (#790): one row per distinct
	// (pooled text, author) pair seen on sessions, so a text two profiles both
	// wrote is left untagged instead of credited to whichever ran first.
	// Server-only, like reflections.authorTag; unused once the backfill is done.
	reflection_author_claims: defineTable({
		authorTag: v.string(),
		displayText: v.string(),
	}).index("by_displayText_and_authorTag", ["displayText", "authorTag"]),

	// ===========================================================
	// 11. REFLECTION REPORTS
	// ===========================================================
	//
	// User-submitted reports for offensive or harmful content
	// in the peer reflection pool. Required by App Store
	// Guideline 1.2 (UGC moderation mechanism).
	//
	// Auto-flag heuristic: ≥3 reports flips reflection.status
	// to "flagged", which removes it from all active indexes.
	//
	reflection_reports: defineTable({
		createdAt: v.number(),
		reason: v.union(
			v.literal("offensive"),
			v.literal("self_harm"),
			v.literal("spam"),
			v.literal("other")
		),
		reflectionId: v.id("reflections"),
		reporterProfileId: v.id("emotional_profiles"),
	})
		.index("by_reflection", ["reflectionId"])
		.index("by_profile_reflection", ["reporterProfileId", "reflectionId"]),

	// ===========================================================
	// 7b. REFLECTION RESONANCES
	// ===========================================================
	//
	// Junction table for deduplicating "I feel this too" taps.
	// One record per (profile, reflection) pair.
	// Enables true toggle (insert/delete) and prevents inflated
	// counts from reinstalls or remounts.
	//
	reflection_resonances: defineTable({
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		reflectionId: v.id("reflections"),
	})
		.index("by_profile_reflection", ["emotionalProfileId", "reflectionId"])
		.index("by_reflection", ["reflectionId"]),

	// ===========================================================
	// 7. REFLECTIONS
	// ===========================================================
	//
	// The anonymized peer reflection pool.
	//
	// NO reference to users, profiles, or sessions. What this
	// guarantees, and no more (ADR 0002): a reflection cannot be
	// traced to its contributor without REFLECTION_AUTHOR_KEY,
	// which only the server holds. Two caveats a feature must not
	// build past:
	// - `authorTag` is an HMAC of the contributor's profile id
	//   under that key, so the key plus the profiles table links
	//   a tagged row to its contributor.
	// - A session keeps an exact copy of the text it contributed
	//   (`distilledText`), so database access alone can link a
	//   session-sourced row to its session by matching text.
	//
	// The content is AI-distilled — not raw user text.
	// The AI rewrites to capture emotional essence while
	// stripping identifying details.
	//
	reflections: defineTable({
		// Deliberately imprecise — rounded to nearest day
		// to prevent timing-based de-anonymization.
		addedAt: v.number(),
		// Keyed hash of the contributor's profile id (lib/reflectionAuthor.ts),
		// so a contributor is never shown their own. Server-only: stripped from
		// every client and admin response. Unset on seeds, on rows pooled while
		// the key was missing, and on follow-up shares pooled before #790.
		authorTag: v.optional(v.string()),
		// The AI-distilled reflection text.
		// Written by the articulation engine to capture emotional
		// essence without identifying details. 1-3 sentences.
		displayText: v.string(),

		// Nuanced label for precision matching.
		granularLabel: v.optional(v.string()),

		// Intensity from the source session's classification.
		intensity: v.number(),

		// Whether this was part of the manually curated launch pool.
		isSeed: v.boolean(),

		// --- Matching Fingerprint ---

		// Broad emotion for primary matching.
		primaryEmotion: v.string(),

		// --- Quality & Ranking ---

		// How many users tapped "I feel this too."
		// Higher = shown more often = organic quality ranking.
		resonanceCount: v.number(),

		// --- Moderation ---

		status: v.union(
			v.literal("active"), // Visible in the pool
			v.literal("flagged"), // Pulled for review
			v.literal("removed") // Permanently removed
		),

		// Life domain tags for contextual matching.
		thematicTags: v.array(v.string()),
	})
		// Primary matching: find reflections for a given emotion.
		.index("by_emotion", ["primaryEmotion", "status"])

		// Precision matching with granular labels.
		.index("by_granular", ["granularLabel", "status"])

		// Quality ranking: most resonant reflections first.
		.index("by_resonance", ["status", "resonanceCount"])

		// Moderation queue.
		.index("by_status", ["status", "addedAt"])

		// Seed-dedup lookup: "does this curated seed reflection already exist?"
		.index("by_seed_displayText", ["isSeed", "displayText"]),

	// ===========================================================
	// ADMIN SEARCH INDEX JOBS (convex/admin/searchIndex.ts)
	// ===========================================================
	//
	// One row per re-index a staff member starts from the admin's Search
	// index page, for the meaning indexes that backfill in one action
	// (exercises, xolacers). The migration-run ones keep their state in the
	// migrations component. The scheduled function's own state says whether
	// the job is still running.
	search_index_jobs: defineTable({
		index: v.union(v.literal("exercises"), v.literal("xolacers")),
		jobId: v.id("_scheduled_functions"),
		startedBy: v.string(), // Clerk subject of the staff member
		startedByName: v.string(), // their name as the token had it
	}).index("by_index", ["index"]),

	// ===========================================================
	// 21. SEMANTIC PROFILES (Cognition Layer §1.2)
	// ===========================================================
	//
	// The AI-written narrative of who this person is emotionally.
	// Written ONLY by the Reflection Agent (Phase 3); read by the
	// articulator context and, progressively, the insights UI.
	//
	// Versioning is append-only: each consolidation pass inserts a
	// new row and moves emotional_profiles.currentSemanticProfileId.
	// Rollback = point the pointer at an older row. Old versions are
	// swept by retention; ALL versions die in dataWipe/accountDeletion.
	//
	// Written in user-safe, non-clinical language from day one — the
	// same artifact is both the internal working document and the
	// earned insights surface.
	//
	semantic_profiles: defineTable({
		// What lands: tone that gets confirmations, mirror length preference.
		// Written by the Phase 4 tone loop via the consolidation pass.
		calibration: v.optional(v.string()),

		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		// e.g. "anger usually masks fear; goes quiet rather than escalating"
		emotionalSignatures: v.optional(v.string()),

		// --- Narrative sections ---
		// What this person keeps carrying.
		recurringThemes: v.optional(v.string()),
		// Where things have been heading recently. Fast-moving — the
		// post-session light pass updates this most often.
		trajectory: v.optional(v.string()),

		// The last in-place write (trajectory, calibration); absent until one.
		// Data retention reads it: a version last written before the cutoff was
		// built only from sessions retention purges (#1075).
		updatedAt: v.optional(v.number()),

		// Monotonic version number per profile (1, 2, 3...).
		version: v.number(),

		// Which writer produced this version, for feedback attribution
		// ("confirmation rate dropped after profile v14") and auditability.
		// Format mirrors mirrorModelVersion: "{writer}-v{N}-{model}".
		writerVersion: v.string(),
	})
		// Pointer resolution + version history, newest first.
		.index("by_profile_version", ["emotionalProfileId", "version"]),

	// ===========================================================
	// 5. SESSION TURNS
	// ===========================================================
	//
	// Each refinement loop within a session. When the user says
	// "Not quite" and the AI tries again, that's a turn.
	//
	// Stored separately because:
	// 1. A session can have 0-2 turns.
	// 2. Each turn has its own analytical value.
	// 3. The delta between turn 1 and the final confirmed mirror
	//    is the purest signal for improving the AI.
	//
	session_turns: defineTable({
		createdAt: v.number(),

		// Which model version produced this revision.
		modelVersion: v.string(),

		// The AI's revised mirror after this feedback.
		revisedMirrorText: v.string(),
		sessionId: v.id("sessions"),

		// Sequential order within the session (1, 2).
		turnNumber: v.number(),

		// What the user indicated.
		userFeedback: v.union(
			v.literal("not_quite"), // Mirror didn't land
			v.literal("say_more") // User wants to add more input
		),

		// Additional text the user provided to guide the AI.
		// For "not_quite": "It's more like frustration than anger"
		// For "say_more": the additional raw input.
		userInput: v.optional(v.string()),
	})
		// Reconstruct the full refinement history for a session.
		.index("by_session", ["sessionId", "turnNumber"]),

	// ===========================================================
	// 4. SESSIONS
	// ===========================================================
	//
	// The atomic unit of the product. One session = one complete
	// emotional processing cycle from entry to close.
	//
	// Key design decisions:
	// - State machine tracks exactly where users are and where
	//   they drop off.
	// - rawInput stores the user's plaintext. Convex encrypts at rest;
	//   TLS encrypts in transit. No app-level encryption needed.
	// - inputDuration and freezeOccurred capture pre-articulation
	//   behavior that is emotionally meaningful signal.
	// - mirrorModelVersion tracks which AI produced this mirror,
	//   enabling quality comparison across prompt iterations.
	//
	sessions: defineTable({
		askPersonName: v.optional(v.boolean()),
		// The companion's name for this talk (#601): spaceName at start, or a
		// rename mid-talk. Kept: the talk's mirror says who it was with.
		companionName: v.optional(v.string()),
		completedAt: v.optional(v.number()), // Session closed

		// What happened after the mirror was shown.
		// Optional: not set until confirmed/abandoned.
		confirmationState: v.optional(
			v.union(
				v.literal("confirmed"), // "That's it" on first try
				v.literal("refined"), // Confirmed after 1-2 "Not quite" loops
				v.literal("gave_up"), // AI couldn't get it right, user proceeded anyway
				v.literal("abandoned") // User left during mirror stage
			)
		),

		// If "peers" — did they contribute their reflection.
		contributedReflection: v.optional(v.boolean()),

		// --- Timestamps ---
		createdAt: v.number(), // Session initiated

		// Dynamic prompt shown, if different from default.
		// Null = "What's here right now?"
		customPrompt: v.optional(v.string()),

		// Optional: set when input is submitted.
		dayOfWeek: v.optional(v.number()), // 0-6, Sunday = 0

		// AI-distilled first-person anonymous reflection.
		// Generated speculatively after mirror delivery.
		// Shown to user at contribution prompt for consent.
		distilledText: v.optional(v.string()),

		// --- Unlock moment (#523) ---

		// The domains this session's reading moved out of warming, stamped at
		// completion. `first`: nothing was unlocked before it. `seenAt`: the
		// session-end beat showed; unset next day → one generic push. Lives and
		// dies with the session, so retention and wipe carry it.
		domainUnlock: v.optional(
			v.object({
				domains: v.array(domainValidator),
				first: v.boolean(),
				seenAt: v.optional(v.number()),
			})
		),
		// Reported by the client once connected; the webhook DELETEs it (#595).
		elevenLabsConversationId: v.optional(v.string()),
		// --- Ownership ---
		emotionalProfileId: v.id("emotional_profiles"),

		// --- Input ---

		// How the user entered. "open_prompt" = free text (MVP).
		// Future: "body_scan", "word_cloud", "voice".
		// Tracked from day one so adding entry modes doesn't
		// require schema migration.
		entryType: v.union(
			v.literal("open_prompt"),
			v.literal("guided_entry"),
			v.literal("body_scan"),
			v.literal("word_cloud"),
			v.literal("voice"),
			v.literal("talk") // A companion talk (#592): rawInput is the person's lines only
		),
		errorCode: v.optional(sessionErrorCodeValidator),

		// Error message when state is "error" (AI processing failure).
		errorMessage: v.optional(v.string()),

		// Structured resources delivered alongside the escalation mirror.
		// Passed from safeguard engine through deliverMirror so the client
		// has them in a single subscription with zero extra queries.
		escalationResources: v.optional(v.array(resourceValidator)),

		// --- Safety ---

		// Whether this session triggered escalation.
		// Optional: not set until AI processing completes.
		escalationTriggered: v.optional(v.boolean()),

		// If "solo" — which exercise was selected.
		exerciseId: v.optional(v.id("exercises")),

		// Each exercise's similarity to the session text at mirror time (#569),
		// keyed on title, so the swap sheet ranks exactly as the match did.
		// Absent = no vector (first session, embed or search failed).
		exerciseSimilarity: v.optional(v.record(v.string(), v.number())),

		// Claude-filled slot values for the matched exercise (e.g. user_phrase).
		exerciseSlots: v.optional(v.record(v.string(), v.string())),
		// What decided requiresFollowUp when the session closed: the classifier,
		// gave_up, escalation, or none; compounding when it alone started one
		// later (followUps.createAndStart). Internal, never shown. Absent on
		// sessions closed before it existed.
		followUpDecidedBy: v.optional(followUpDecisionSourceValidator),

		// Workflow ID returned by workflow.start(). Stored here so:
		// (1) markReturn can target the right workflow on app open
		// (2) the workflow can be cancelled early (return / supersede / wipe).
		// Uses the component's branded WorkflowId validator, not v.string().
		followUpWorkflowId: v.optional(vWorkflowId),

		// How long they froze, in milliseconds. Only populated
		// if freezeOccurred is true.
		freezeDuration: v.optional(v.number()),

		// Did the user sit on the entry screen for 30+ seconds
		// without typing? Pre-articulation difficulty is itself
		// a signal worth tracking.
		// Optional: not set until input_received state.
		freezeOccurred: v.optional(v.boolean()),

		// The Library entry this session was opened from ("Reflect on this", #413).
		fromEntryId: v.optional(v.id("library_entries")),

		// --- Confidence-aware mirroring ---
		// A reach went out on this session: the mirror said plainly that what the
		// feeling attaches to was not in the words yet. Session-scoped, and the
		// source of the per-profile same-day guard (one reach per calendar day).
		// Named gapNamed, not reach*, so it never collides with the notification
		// Reach (notification_log.reachUsed) — see CONTEXT.md.
		gapNamed: v.optional(v.boolean()),

		// Milliseconds from first keystroke to "Let it out" tap.
		// Emotionally meaningful: someone who types 200 words in
		// 30 seconds is flooding. Someone who takes 5 minutes is
		// deliberating. The AI can use this to calibrate energy.
		inputDuration: v.optional(v.number()),

		// --- Burn / Keep ---
		// Whether the user chose to keep this session in the system.
		// undefined → Mirror session (always kept until toggle ships).
		// false → ephemeral / vent-originated → distiller/anonymizer skip it.
		kept: v.optional(v.boolean()),

		// When this session's kindling started being set up: stamped where
		// `generate.run` is queued for a Plus member whose session qualifies
		// (paths/settingUp.ts), removed when that run ends, whatever the outcome,
		// or by the backstop. Present only while setting up, so Today's card can
		// say so (`paths.settingUp.get`). Never set on older rows.
		kindlingSettingUpAt: v.optional(v.number()),

		// Which exercise the matcher picked at mirror time.
		matchedExerciseId: v.optional(v.id("exercises")),

		// Convex file storage ID for the ElevenLabs TTS audio of the mirror text.
		// Generated async after mirror delivery; null until ready.
		mirrorAudioStorageId: v.optional(v.id("_storage")),

		// Which version of the articulation engine produced this.
		// Format: "articulator-v{N}-{model}", e.g. "articulator-v2-sonnet-5.5" (ARTICULATOR_VERSION)
		// Critical for tracking quality across prompt iterations.
		// Optional: not set until mirror_delivered state.
		mirrorModelVersion: v.optional(v.string()),

		// --- Mirror ---

		// The AI's articulation. 1-3 sentences.
		// Optional: not set until mirror_delivered state.
		mirrorText: v.optional(v.string()),
		// Where on the heavier ↔ lighter slider the user let go: 0 heavier … 0.5 the
		// same … 1 lighter. Optional: older clients send only the word above.
		moodPosition: v.optional(v.number()),

		// --- Path ---

		pathChosen: v.optional(
			v.union(
				v.literal("solo"), // Sit with this
				v.literal("peers"), // You're not alone
				v.literal("exit") // I just needed to say it
			)
		),

		// Whether they finished the chosen path.
		pathCompleted: v.optional(v.boolean()),
		// What the companion calls the person this talk (#602), and whether it
		// asks (their first talk, until they answer).
		personName: v.optional(v.string()),

		// --- Post-Session Mood ---

		// How the user feels after the session.
		// Optional: only set if the user engages with the mood check.
		postSessionMood: v.optional(
			v.union(
				v.literal("lighter"),
				v.literal("same"),
				v.literal("heavier"),
				v.literal("unsure")
			)
		),

		// What the pipeline is doing while state is "processing", so the waiting
		// copy is literally true (rule 12). Absent = still reading the input;
		// "connecting" = writing with an episodic memory at/above
		// EPISODIC_CONNECT_FLOOR. Cleared on every transition into "processing".
		processingStage: v.optional(
			v.union(v.literal("writing"), v.literal("connecting"))
		),
		// When ElevenLabs confirmed their copy deleted (webhook or sweeper, #595).
		providerDeletedAt: v.optional(v.number()),

		// The user's raw text. Optional: not set until input_received state.
		rawInput: v.optional(v.string()),

		// Character count of the raw input. Useful for analysis
		// without decrypting content.
		// Optional: not set until input_received state.
		rawInputLength: v.optional(v.number()),

		// Was a follow-up warranted for this session? Set at completion from
		// the preliminary AI/escalation flag (deliverMirror) combined with
		// gave_up. Drives the profile Follow-Ups section and the workflow gate.
		requiresFollowUp: v.optional(v.boolean()),

		// --- Follow-Up System ---

		// Safeguard level computed at mirror delivery. Persisted so the follow-up
		// cadence can distinguish crisis (→ Acute tier) from elevated. Stored for
		// all sessions, not just escalations.
		safeguardLevel: v.optional(
			v.union(
				v.literal("none"),
				v.literal("gentle"),
				v.literal("elevated"),
				v.literal("crisis")
			)
		),

		// --- Semantic matching (Xolace+) ---
		// Precomputed peer-reflection ids from RAG vector search, written by
		// computeSemanticMatches for premium users when the peers path is chosen.
		// matchForSession returns these when present; otherwise it falls back to
		// the tag-based cascade (also the graceful path if the embed action failed).
		semanticMatchIds: v.optional(v.array(v.id("reflections"))),

		// --- Duration ---

		// Total session time in milliseconds.
		sessionDuration: v.optional(v.number()),

		// Whether this session started during the "night mode" window (10pm–4am).
		// Captured at session start; copy and theme stay locked to this mode
		// for the full session regardless of clock changes mid-session.
		sessionMode: v.optional(v.union(v.literal("day"), v.literal("night"))),

		// --- State Machine ---
		// Every transition is a product insight.
		// "Where do users drop off?" is answered by querying
		// the distribution of terminal states.
		state: v.union(
			v.literal("initiated"), // App opened input screen
			v.literal("input_received"), // User tapped "Let it out"
			v.literal("processing"), // Breath animation, AI working
			v.literal("mirror_delivered"), // Mirror shown, awaiting response
			v.literal("confirmed"), // User tapped "That's it"
			v.literal("path_selected"), // User chose a path
			v.literal("path_in_progress"), // Doing exercise / viewing reflections
			v.literal("completed"), // Session fully closed
			v.literal("abandoned"), // User left before completing
			v.literal("error") // AI processing failed, user can retry
		),

		// Exercises swapped into during the session (append-only, bounded ≤2).
		swappedExerciseIds: v.optional(v.array(v.id("exercises"))),
		// The check-in a talk was opened from (#1108), and the lines about it
		// that end talkMemory. Each turn checks it is still theirs to hear
		// (`checkInForTalk`) and leaves those lines out once it isn't: its
		// anchor forgotten or corrected, its session no longer recited.
		talkCheckIn: v.optional(
			v.object({ cardId: v.id("follow_up_cards"), text: v.string() })
		),
		// Which companion served the talk (#606), "companion-v{N}-{model}"; the
		// last turn's, should the agent's model change mid-talk. Evals group its
		// mirror by it beside mirrorModelVersion (byCompanion).
		talkCompanionVersion: v.optional(v.string()),
		// The fixed crisis line was spoken: it is said once per talk.
		talkCrisisLineSpoken: v.optional(v.boolean()),
		// How plainly it speaks this talk (#603), and whether they asked it to
		// slow down mid-talk: shorter lines and [slow] from then on.
		talkDirectness: v.optional(talkDirectnessValidator),
		talkFlaggedAt: v.optional(v.number()),
		// The after-talk check's findings (#606), set as the talk closes; read
		// through talk.check.flagged for the CEO's review. Bounded by the
		// companion's lines (MAX_TALK_LINES).
		talkFlags: v.optional(v.array(talkIssueValidator)),
		// A "Say more" reopening (#604): the seq its lines start at. ElevenLabs
		// numbers a reopening's lines from 0; the ones before this are the earlier thread.
		talkFromSeq: v.optional(v.number()),

		// --- Talk (entryType "talk", #592) ---
		// Random per-talk secret, handed only to the person who started it. The
		// Custom LLM endpoint serves a turn only when ElevenLabs relays it back
		// with the sessionId (via the extra body), binding the talk to this session.
		talkKey: v.optional(v.string()),
		// What the companion knows of the person, rendered once at talk start
		// (#598): the cached prompt prefix. Cleared when the talk closes.
		talkMemory: v.optional(v.string()),
		// The memory generation (`preferences.personalMemoryGeneration`) talkMemory
		// and talkRecall were made under. A copy from another generation is from
		// before memory was last turned off or on and is never served. Absent on
		// copies made before it existed (memory/gate.ts, talk/remember.ts).
		talkMemoryGeneration: v.optional(v.number()),
		// Ended with "Just end" rather than "End and make my mirror": the mirror is
		// still made, then the session closes into the timeline instead of
		// opening on home. Cleared if the mirror escalates, so its help shows.
		talkMirrorLater: v.optional(v.boolean()),
		// How many times the server has retried a "Just end" talk's failed mirror
		// (sessions.failSession). Nobody is on home to press Retry for it.
		talkMirrorRetries: v.optional(v.number()),
		// Episodic recall during a talk (#598): the latest hits, read by the next
		// turn, and every memory key surfaced so far. Absent with memory off.
		talkRecall: v.optional(
			v.object({ lines: v.array(v.string()), surfaced: v.array(v.string()) })
		),
		// Safety during the talk (#599): the highest level it reached, never
		// lowered. Read each turn (safety skill, help on screen) and by
		// generateMirror (session level = max of this and the end verdict).
		talkSafety: v.optional(talkPeakValidator),
		talkSlowed: v.optional(v.boolean()),

		// The feeling words the person picked on the write screen (B10), apart
		// from what they wrote: a "word_cloud" entry picked only words, a
		// "guided_entry" picked words and wrote. Absent from older builds.
		textures: v.optional(v.array(v.string())),

		// --- Temporal Context ---
		// Stored explicitly for fast pattern queries without
		// needing to compute from timestamps every time.

		// Optional: set when input is submitted.
		timeOfDay: v.optional(
			v.union(
				v.literal("early_morning"), // 5am-8am
				v.literal("morning"), // 8am-12pm
				v.literal("afternoon"), // 12pm-5pm
				v.literal("evening"), // 5pm-9pm
				v.literal("late_night") // 9pm-5am
			)
		),

		// Tone used to generate this session's mirror.
		// Optional for historical sessions created before this field existed.
		toneUsed: v.optional(
			v.union(
				v.literal("poetic"),
				v.literal("gentle"),
				v.literal("direct"),
				v.literal("adaptive"),
				v.literal("witnessed")
			)
		),
		updatedAt: v.number(), // Last state transition
	})
		// Timeline screen: user's sessions, newest first.
		.index("by_profile_time", ["emotionalProfileId", "createdAt"])
		// Their sessions active since a time, a reopened Talk included: whether
		// they came back after an event (memory/checkIns.ts cameBackSince).
		.index("by_emotionalProfileId_and_updatedAt", [
			"emotionalProfileId",
			"updatedAt",
		])

		// Dropout analysis: where do sessions end?
		.index("by_profile_state", ["emotionalProfileId", "state"])

		// Safety monitoring: flagged sessions.
		.index("by_escalation", ["escalationTriggered", "createdAt"])

		// Aggregate analytics.
		.index("by_date", ["createdAt"])

		// Abandoned-session sweep: stale sessions in a given non-terminal state.
		.index("by_state_and_updatedAt", ["state", "updatedAt"])

		// Model quality tracking: compare confirmation rates across versions.
		.index("by_model_version", ["mirrorModelVersion", "confirmationState"])

		// Same-day reach guard: "has this profile reached today" in one read.
		.index("by_profile_gapNamed", [
			"emotionalProfileId",
			"gapNamed",
			"createdAt",
		])

		// Abandoned-session sweep: talks that ended with nothing to mirror
		// (no rawInput) are removed with their transcript (#588).
		.index("by_entryType_and_state_and_rawInputLength", [
			"entryType",
			"state",
			"rawInputLength",
		])

		// Talks whose ElevenLabs copy isn't deleted yet (#595): unstamped, with a
		// conversation id. Also the webhook's lookup by conversation id.
		.index("by_providerDeletedAt_and_elevenLabsConversationId", [
			"providerDeletedAt",
			"elevenLabsConversationId",
		])

		// After-talk review queue (#606): flagged talks, newest first.
		.index("by_talkFlaggedAt", ["talkFlaggedAt"])

		// Today's kindling card: this profile's session whose kindling is being
		// set up, newest first, in one read (`paths.settingUp.get`).
		.index("by_emotionalProfileId_and_kindlingSettingUpAt", [
			"emotionalProfileId",
			"kindlingSettingUpAt",
		]),

	// Emotional signatures as insights (#1083): how a user's feelings tend to
	// behave, written by the consolidation pass for Xolace Plus only, each
	// citing the sessions it rests on (two at least). A reader sees one only
	// while every cited session is still in reach; it goes with any of them
	// (lib/sessionCascade.ts), with memory off, the data wipe and account
	// deletion. Read only through the memory gate.
	signature_insights: defineTable({
		citedSessionIds: v.array(v.id("sessions")),
		emotionalProfileId: v.id("emotional_profiles"),
		// The consolidation run that wrote it; a run's end clears older runs'.
		runAt: v.number(),
		text: v.string(),
		writtenAt: v.number(),
	}).index("by_emotionalProfileId_and_runAt", ["emotionalProfileId", "runAt"]),

	// What a profile spent sparks on (#698), one row per purchase. Written only
	// through convex/achievements/sparks.ts, in the transaction that lowers
	// `sparkBalance`. Survives a data wipe like the counters; removed by
	// account deletion.
	spark_spends: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		item: v.literal("streak_freeze"),
		// The price paid, so a later price change never rewrites history.
		sparks: v.number(),
		spentAt: v.number(),
	}).index("by_emotionalProfileId", ["emotionalProfileId"]),

	// Steadiness insights (#525, #526, ADR 0019): written by the Reflection
	// Agent's consolidation pass, only after the quality gate passes. Each run
	// replaces the last run's set. Retention drops a row once its oldest cited
	// session is past the cutoff; a wipe or account deletion drops every row.
	steadiness_insights: defineTable({
		citedSessionIds: v.array(v.id("sessions")),
		// What the text claims about the lead domain against its usual (#526):
		// anything but "none" waits for that domain to settle.
		direction: v.optional(
			v.union(v.literal("lower"), v.literal("higher"), v.literal("none"))
		),
		// One domain; an overall insight names every domain it spans, the lead one first.
		domains: v.array(domainValidator),
		emotionalProfileId: v.id("emotional_profiles"),
		kind: v.union(
			// Overall (under the dial), then per-domain (#526).
			v.literal("thread"),
			v.literal("crowding"),
			v.literal("say_vs_after"),
			v.literal("relief"),
			v.literal("absence"),
			// DEPRECATED(remove-after: no steadiness_insights row has these kinds): #525's
			// first build; never shown (insightsFor drops them), replaced by each profile's next run.
			v.literal("link"),
			v.literal("helped"),
			v.literal("then_now"),
			v.literal("shape")
		),
		oldestCitedAt: v.number(),
		// The consolidation run that wrote it; a run's end clears older runs' rows (#531).
		runAt: v.number(),
		// Each named domain's raw steadiness when written, in `domains` order: the
		// insight is hidden once one moves past its reliable-change band (#526).
		scoresAt: v.optional(v.array(v.number())),
		text: v.string(),
		writtenAt: v.number(),
	}).index("by_emotionalProfileId_and_oldestCitedAt", [
		"emotionalProfileId",
		"oldestCitedAt",
	]),

	// ===========================================================
	// STREAM WEBHOOK DEDUPE
	// ===========================================================
	//
	// One row per Stream event we have already counted, keyed by the stable
	// `X-Webhook-Id` header Stream reuses across retries of the same event.
	// Stream retries any delivery it cannot confirm, and a replayed
	// `message.new` would otherwise increment `messageCount` twice — handing a
	// pair the rating gate they had not actually reached. Purged by the xolacer
	// sweep once a day old, far past Stream's retry window.
	//
	stream_webhook_events: defineTable({
		webhookId: v.string(),
	}).index("by_webhookId", ["webhookId"]),

	// A talk's open reservation of talk time (#596): reserved at start, gone
	// once the post-call webhook settles it or the sweeper releases it. The
	// ledger itself lives in the credits component (convex/talk/time.ts).
	talk_charges: defineTable({
		// The allotted credits' charge. Absent when the hold took only
		// purchased credits (#968); always set on rows from before it.
		chargeId: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		// Set when its talk closes: the charge is settling until the webhook lands.
		endedAt: v.optional(v.number()),
		// The purchased credits' charge and how much of `reserved` it holds
		// (#968): a hold takes allotted credits first, then purchased. Absent
		// on rows from before #968 and on holds within the allotted credits.
		purchasedChargeId: v.optional(v.string()),
		purchasedReserved: v.optional(v.number()),
		reserved: v.number(), // seconds, both buckets together
		sessionId: v.id("sessions"),
		startedAt: v.number(),
		// The opening it reserved for (#604): a reopening has its own key and
		// row. Absent on rows from before #604: the session's only one.
		talkKey: v.optional(v.string()),
	})
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_sessionId", ["sessionId"])
		.index("by_startedAt", ["startedAt"]),

	// Every ElevenLabs conversation of a talk (#604): a "Say more" reopening is
	// a conversation of its own. Maps a webhook back to its opening's charge
	// and holds the id until their copy is deleted. `sessions.elevenLabsConversationId`
	// stays the first one's, as before.
	talk_conversations: defineTable({
		conversationId: v.string(),
		providerDeletedAt: v.optional(v.number()),
		sessionId: v.id("sessions"),
		talkKey: v.string(),
	})
		.index("by_sessionId", ["sessionId"])
		.index("by_providerDeletedAt_and_conversationId", [
			"providerDeletedAt",
			"conversationId",
		]),

	// Intake v2's Talk demo (#714): one per person, no words kept. Opened as
	// the demo shows; `spokeAt` is set the moment its one turn is claimed, and
	// from then on neither another turn nor another demo is served.
	talk_demos: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		// How the one turn ended: Flux's question, or crisis support.
		endedBy: v.optional(v.union(v.literal("reply"), v.literal("safety"))),
		openedAt: v.number(),
		spokeAt: v.optional(v.number()),
	}).index("by_emotionalProfileId", ["emotionalProfileId"]),

	// Both sides of a companion talk, one row per line, as the Custom LLM
	// endpoint served it (#588). The only lasting copy; same lifetime as its
	// session (SESSION_CASCADE_TABLES). The session's rawInput is built from
	// the person's lines at the end.
	talk_turns: defineTable({
		// The companion's reply as we served it, until ElevenLabs' next resend
		// of the history (what was actually spoken) replaces it. Stays when the
		// talk ends on it.
		provisional: v.optional(v.boolean()),
		role: v.union(v.literal("person"), v.literal("companion")),
		seq: v.number(), // 0-based position in the talk
		sessionId: v.id("sessions"),
		text: v.string(),
	}).index("by_session_and_seq", ["sessionId", "seq"]),

	// Talk usage rolled up per UTC month and tier (#971), for admin's usage
	// view: added to when a talk settles (credits/usage.ts), never per
	// person. A tier's month is split over a few shards (by profile) so
	// concurrent settles rarely write the same row. Counts only from #971 on.
	talk_usage_months: defineTable({
		month: v.string(), // "YYYY-MM", UTC
		// Seconds the settled talks ran, past the hold or under the free
		// minimum too (each rounded up): what the provider bills.
		seconds: v.number(),
		shard: v.number(),
		talks: v.number(),
		// The person's tier when the talk settled.
		tier: v.union(v.literal("free"), v.literal("plus")),
		// Talks under the free minimum: counted in `talks`, not charged.
		unchargedTalks: v.number(),
		// Connected talks the sweep released: their end was never reported,
		// so they are in neither `talks` nor `seconds`. Absent when none.
		unreportedTalks: v.optional(v.number()),
	}).index("by_month_and_tier_and_shard", ["month", "tier", "shard"]),

	// This deployment's Telegram bot (#765): a single row, absent on a
	// deployment with no bot. Written by outreach/telegram/bot.ts's
	// `configureBot` (run by hand), plus the drift cron's last pending count.
	telegram_bot: defineTable({
		configuredAt: v.number(),
		// What the daily drift check last saw, to tell a growing backlog.
		lastPendingUpdateCount: v.optional(v.number()),
		// SHA-256 of the webhook `secret_token`; the secret itself is never stored.
		secretHash: v.string(),
		// From `getMe`, without the `@`.
		username: v.string(),
	}),

	// Topic decoration (#353): a shared topic suffix (`sadness`) may carry its
	// own cover and display title for the Browse topic grid. One row per slug
	// across both families; membership stays "≥ 1 active track" — a row here
	// never adds a tile. Cascade-exempt for the same reason as `audio_tracks`.
	topics: defineTable({
		editedBy: v.optional(v.string()), // Clerk subject of the staff member who last changed it in the admin
		slug: v.string(), // the shared suffix, validated against the model catalogue at write
		thumbhash: v.optional(v.string()), // base64 ThumbHash of the cover
		thumbKey: v.string(), // R2 key, content-addressed: `thumb/${thumbSha256}.<ext>`
		thumbSha256: v.string(),
		title: v.optional(v.string()), // curated display title; else derived from the slug
		updatedAt: v.optional(v.number()), // last write by the admin
	})
		.index("by_slug", ["slug"])
		.index("by_thumbKey", ["thumbKey"]), // discardUpload: is this blob still referenced?

	// One row per achievement a profile has earned (#685). Locked achievements
	// have no row: the code catalog (convex/achievements/catalog.ts) supplies
	// them. Inserted only through convex/achievements/award.ts. Never taken
	// back once earned; survives a data wipe, removed by account deletion.
	user_achievements: defineTable({
		// Permanent catalog id (`joined`, `streak-30`, …), never renamed.
		achievementId: v.string(),
		earnedAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		// A streak milestone's rung only: what that day added and its week
		// (B14, achievements/milestoneDetail.ts). Rows from before B14 have none.
		milestone: v.optional(milestoneDetailValidator),
		// When the user pinned it to their profile row (#699); unset when not pinned.
		// Set only through convex/achievements/pins.ts.
		pinnedAt: v.optional(v.number()),
		// When the missed-beat check sent this unlock's push, or found it over the
		// daily cap (#700). Backfill rows never push.
		pushedAt: v.optional(v.number()),
		// When the in-app unlock moment showed it.
		seenAt: v.optional(v.number()),
		// How the user hears of it: "live" through the unlock moment and push,
		// "backfill" only through the quiet summary. Quiet rows aren't all from the
		// backfill: awards before it land quiet (achievements/award.ts), and so do
		// live badges left unseen for a week (achievements/unlock.ts).
		source: v.union(v.literal("live"), v.literal("backfill")),
		// Sparks credited at award time, so a later catalog change never
		// rewrites what was earned.
		sparks: v.number(),
	})
		.index("by_emotionalProfileId_and_achievementId", [
			"emotionalProfileId",
			"achievementId",
		])
		.index("by_emotionalProfileId_and_earnedAt", [
			"emotionalProfileId",
			"earnedAt",
		])
		// The unlock moment's read (#693): live rows not yet shown; and the
		// missed-beat check's (#700): of those, the ones not yet pushed.
		.index("by_emotionalProfileId_and_source_and_seenAt_and_pushedAt", [
			"emotionalProfileId",
			"source",
			"seenAt",
			"pushedAt",
		]),
	// ===========================================================
	// 1. USERS
	// ===========================================================
	//
	// The authentication shell. Deliberately thin.
	// Contains NOTHING emotional.
	users: defineTable({
		// --- Account State ---

		// Active, suspended, soft-deleted, or actively purging.
		// "deleted" means deletion has been requested — the purge
		// sweep will claim it. "purging" means the sweep has claimed
		// it and a purgeUser drain is in flight; this claim keeps the
		// sweep from re-selecting (and double-enqueuing) the same user.
		accountStatus: v.union(
			v.literal("active"),
			v.literal("suspended"),
			v.literal("deleted"),
			v.literal("purging")
		),
		// "email" is the Clerk test-email sign-in that dev and E2E builds use
		// (apps/mobile/src/features/first-run/e2e); store builds only send apple/google.
		authProvider: v.union(
			v.literal("apple"),
			v.literal("google"),
			v.literal("email")
		),

		// The verified Clerk user id (identity.subject, "user_..."), set server-side
		// from the JWT — never the client. Not their email. Not their name.
		authProviderAccountId: v.string(),

		// --- Timestamps ---
		createdAt: v.number(),

		// When the user requested account deletion.
		// Triggers the data purge pipeline.
		// Null if no deletion requested.
		deletionRequestedAt: v.optional(v.number()),

		// The bridge to emotional data.
		emotionalProfileId: v.id("emotional_profiles"),

		isXolacer: v.optional(v.boolean()),

		// Canonical stable identifier from ctx.auth.getUserIdentity().
		// Format: "{issuer}|{subject}". Used for auth lookups.
		tokenIdentifier: v.string(),
		updatedAt: v.number(),
	})
		// Look up user by auth provider credentials.
		// Every authenticated request needs this.
		.index("by_auth_provider", ["authProvider", "authProviderAccountId"])

		// Canonical auth lookup by tokenIdentifier.
		.index("by_token", ["tokenIdentifier"])

		// Find accounts pending deletion for the purge job.
		.index("by_deletion", ["accountStatus", "deletionRequestedAt"])

		// Account status from a profile (the outreach router's deletion gate).
		.index("by_emotional_profile", ["emotionalProfileId"]),

	// ===========================================================
	// XOLACE CHANNEL CACHE (#376)
	// ===========================================================
	//
	// Exactly one row. The shared Xolace broadcast channel (CONTEXT.md, "The
	// Xolace channel") has no `xolacer_conversations` row of its own, so
	// `myConversations` (#377) needs its last-message text/sender/time from
	// somewhere else — kept current by the same `message.new` webhook that
	// maintains `messageCount` for a real conversation, special-cased onto
	// this table instead.
	//
	xolace_channel_cache: defineTable({
		// When the last message push went out (#378). Read the same way as a
		// conversation's `lastNotifiedUserAt`/`lastNotifiedXolacerAt`: a second
		// message inside `MESSAGE_NOTIFICATION_WINDOW_MS` sends badge-only.
		// Shared across every recipient rather than per-profile — the whole
		// membership is fanned out from one job run per message, so they are
		// always all loud or all silent together.
		lastNotifiedAt: v.optional(v.number()),
		senderId: v.string(),
		sentAt: v.number(),
		text: v.string(),
	}),

	// ===========================================================
	// XOLACER CONVERSATIONS
	// ===========================================================
	//
	// One row per (user, xolacer) pair, ever — re-requesting someone
	// you already talked to reopens this row, never creates a second.
	// The row is the source of truth for lifecycle; Stream only holds
	// message content for accepted conversations.
	//
	// Lifecycle: requested → open → resting ⇄ open, → closed.
	//  - requested: user asked, xolacer hasn't answered (7d expiry).
	//  - open: accepted; counts against the xolacer's volume cap.
	//  - resting: 14d with no message; readable, frees the cap slot.
	//  - closed: declined, expired, blocked, or xolacer left.
	//
	xolacer_conversations: defineTable({
		acceptedAt: v.optional(v.number()),

		// Per-side "hide this from my list" stamps. Not `status` — archiving is
		// one party's view of the row and never changes what the other sees.
		// Read through `isArchivedFor`, which treats any activity landing after
		// the stamp as un-archiving it: a live conversation silently buried
		// behind an archive tap is the wrong failure mode for a support app.
		archivedByUserAt: v.optional(v.number()),
		archivedByXolacerAt: v.optional(v.number()),

		// What this xolacer calls this seeker: the 4 characters after "Camper".
		// Drawn at random when the pair is first created, and stable for the row's
		// whole life, so the same xolacer keeps recognising a returning seeker
		// while another xolacer pairing with them sees an unrelated name. Absent
		// on rows written before the field — those read off their own row id
		// instead, and heal onto this field the next time a mutation touches them
		// (see lib/camperTag).
		camperTag: v.optional(v.string()),
		// Why a conversation is closed — drives the no-guilt copy variant.
		closedReason: v.optional(
			v.union(
				v.literal("declined"),
				v.literal("expired"),
				v.literal("blocked"),
				v.literal("xolacer_left")
			)
		),
		// When the xolacer declined, which is what the re-request cooldown counts
		// from — `requestedAt` would start the clock when the request was sent, so
		// a decline on day six of a week-old request would already be spent.
		// Absent on rows declined before the field existed: those wait for nothing.
		declinedAt: v.optional(v.number()),

		// Per-side delete flags, only ever set on a row that closed as `declined`
		// or `expired` (see `canDelete`). Two flags and not a hard delete so one
		// side can never destroy the other's copy; once both are set the row is
		// purged inline. Unlike archive, these do not reverse — a terminal
		// request row has no activity left to reverse them.
		deletedByUser: v.optional(v.boolean()),
		deletedByXolacer: v.optional(v.boolean()),
		// Drives the resting sweep. Updated by touchConversation on send.
		lastMessageAt: v.optional(v.number()),
		// DEPRECATED(remove-after: no live rows carry it): the row-wide stamp the
		// two fields above replaced. Nothing reads or writes it; kept only so rows
		// written before the split still validate. A stale value is harmless — the
		// window it described was two minutes long.
		lastMessageNotifiedAt: v.optional(v.number()),
		// When a message notification last went out to each side. Two fields and
		// not one: a single row-wide stamp let the seeker's own message open a
		// window that then swallowed the xolacer's reply to it. Absent until that
		// side has been notified once, and written only when a push actually goes
		// out — see `notifyNewMessage`.
		lastNotifiedUserAt: v.optional(v.number()),
		lastNotifiedXolacerAt: v.optional(v.number()),
		// Messages exchanged here, counted server-side by `notifyNewMessage` (the
		// Stream webhook) on every status, so a conversation that keeps going
		// quietly while `resting` still accumulates. Gates rating — see
		// `MIN_MESSAGES_TO_RATE`. Absent on rows that predate the field and read
		// as 0; deliberately not backfilled.
		messageCount: v.optional(v.number()),

		// Where this request came from, derived from session recency at request
		// time (see lib/xolacerSuggestion.conversationOrigin) and recomputed on
		// every transition back into "requested". Absent on rows written before
		// the feature — those read as direct, and are not backfilled. Carries
		// origin only: never the theme, never anything the user hasn't said yet.
		origin: v.optional(v.union(v.literal("suggestion"), v.literal("direct"))),

		requestedAt: v.number(),

		// Which path put this row into `resting`: the xolacer wrapping it up
		// early ("manual") or the 14-day quiet sweep ("quiet"). Same state either
		// way — this only distinguishes them for copy and analytics.
		restingReason: v.optional(v.union(v.literal("manual"), v.literal("quiet"))),

		status: v.union(
			v.literal("requested"),
			v.literal("open"),
			v.literal("resting"),
			v.literal("closed")
		),

		// Stream channel id (not cid). Set on accept; absent while requested.
		streamChannelId: v.optional(v.string()),
		userProfileId: v.id("emotional_profiles"),
		xolacerProfileId: v.id("emotional_profiles"),
	})
		// Seeker-side inbox (prefix scan) and pending-request cap counting.
		.index("by_user_and_status", ["userProfileId", "status"])
		// Volume-cap counting and xolacer-side inbox.
		.index("by_xolacer_and_status", ["xolacerProfileId", "status"])
		// One-conversation-per-pair lookup.
		.index("by_user_and_xolacer", ["userProfileId", "xolacerProfileId"])
		// Cron sweep: open-but-quiet → resting, requested-but-stale → closed.
		.index("by_status_and_lastMessageAt", ["status", "lastMessageAt"]),

	// ===========================================================
	// XOLACER PROFILES
	// ===========================================================
	//
	// Public-facing data for trained peer xolacers (ambassadors).
	// Keyed by emotionalProfileId like every other child table —
	// the Stream chat identity is the pseudonymous profile id, so
	// a xolacer's real-world identity never reaches Stream.
	//
	// A profile is not listed in the directory until the xolacer
	// finishes filling it in (complete) and is taking conversations
	// (active).
	//
	xolacer_profiles: defineTable({
		// Operator/xolacer availability switch. Inactive xolacers stay
		// out of the directory and can't receive new requests, but open
		// conversations keep working.
		active: v.boolean(),
		bio: v.optional(v.string()),

		complete: v.boolean(),

		createdAt: v.number(),

		// All optional until the xolacer publishes. `complete` mirrors
		// "displayName + bio + photoUrl all present" — set server-side
		// on publish, never client-computed.
		displayName: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		photoUrl: v.optional(v.string()),
		ratingCount: v.optional(v.number()),

		// Denormalized rating counters. Convex has no count operator, so the
		// aggregate is maintained by rateConversation rather than scanned.
		// Averages stay hidden until MIN_RATINGS_TO_DISPLAY (see xolacerChat).
		ratingSum: v.optional(v.number()),
		// What this xolacer is comfortable sitting with — max 3, life
		// situations rather than diagnoses (see lib/specialties.ts).
		specialties: v.optional(v.array(specialtyValidator)),
		updatedAt: v.number(),
	})
		.index("by_profile", ["emotionalProfileId"])
		// Directory listing: complete && active.
		.index("by_complete_and_active", ["complete", "active"]),
});
