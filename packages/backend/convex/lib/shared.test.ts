import ts from "typescript";
import { describe, expect, it } from "vitest";
import reviewRules from "../../../../docs/support-kits/review-rules.md?raw";
import { VOICE_CATALOG } from "./elevenLabsVoices";
import {
	announcementRuns,
	compareAppVersions,
	isVoiceSlug,
	KIT_REVIEW,
	KIT_REVIEW_REASONS,
	KIT_TAKEDOWN_REASONS,
	openingTimeAt,
	RETENTION_KEEPS_LONGER,
	retentionShortens,
	VOICE_SLUGS,
} from "./shared";
import sharedSource from "./shared.ts?raw";
import { dataRetentionPreferenceValidator } from "./validators";
import { voiceSlugValidator } from "./voices";

const ENV_ACCESS = /process\.env|import\.meta/;

const source = ts.createSourceFile(
	"shared.ts",
	sharedSource,
	ts.ScriptTarget.Latest,
	true
);

const isTypeOnlyImport = (clause: ts.ImportClause | undefined) => {
	if (!clause) {
		return false;
	}
	const named = clause.namedBindings;
	return (
		clause.isTypeOnly ||
		(!clause.name &&
			named !== undefined &&
			ts.isNamedImports(named) &&
			named.elements.every((e) => e.isTypeOnly))
	);
};

const isDynamicLoad = (node: ts.Node) =>
	ts.isCallExpression(node) &&
	(node.expression.kind === ts.SyntaxKind.ImportKeyword ||
		(ts.isIdentifier(node.expression) && node.expression.text === "require"));

function runtimeImports(file: ts.SourceFile): string[] {
	const found: string[] = [];
	const visit = (node: ts.Node) => {
		const staticImport =
			ts.isImportDeclaration(node) && !isTypeOnlyImport(node.importClause);
		const reExport =
			ts.isExportDeclaration(node) &&
			node.moduleSpecifier !== undefined &&
			!node.isTypeOnly;
		if (staticImport || reExport || isDynamicLoad(node)) {
			found.push(node.getText(file));
		}
		ts.forEachChild(node, visit);
	};
	visit(file);
	return found;
}

const sortedLiterals = (validator: { members: { value: unknown }[] }) =>
	validator.members.map((m) => String(m.value)).sort();

describe("lib/shared, the values every client bundles", () => {
	it("imports nothing at run time", () => {
		expect(runtimeImports(source)).toEqual([]);
	});

	it("reads no environment", () => {
		expect(sharedSource).not.toMatch(ENV_ACCESS);
	});

	it("changes only on purpose: shipped binaries keep the old values", async () => {
		const shared = await import("./shared");
		const values = Object.fromEntries(
			Object.entries(shared).filter(([, v]) => typeof v !== "function")
		);
		expect(values).toMatchInlineSnapshot(`
			{
			  "ANNOUNCEMENT_LINKS_MAX": 20,
			  "ANNOUNCEMENT_SCREENS": [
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
			  ],
			  "ANNOUNCEMENT_TITLE_MAX_CHARS": 80,
			  "BADGE_PIN_LIMIT": 3,
			  "BRIDGE_ADDRESS_TERM_MAX_CHARS": 40,
			  "BRIDGE_NAME_MAX_CHARS": 60,
			  "CHAT_CHECK_REASON_LABELS": {
			    "contact_details": "Contact details",
			    "minors": "Harm to someone under 18",
			    "other": "Other harm",
			    "sexual_content": "Sexual content",
			    "threat": "Threat",
			    "violence": "Violence",
			  },
			  "CHAT_EDIT_WINDOW_MS": 900000,
			  "CHAT_MESSAGE_MAX_CHARS": 4000,
			  "CHAT_REPORT_COPY_DAYS": 30,
			  "CHAT_REPORT_DUE_HOURS": {
			    "normal": 72,
			    "severe": 24,
			    "xolacer": 24,
			  },
			  "CHAT_REPORT_NOTE_MAX_CHARS": 2000,
			  "CHAT_REPORT_REASONS": [
			    "harassment",
			    "sexual_content",
			    "contact_details",
			    "money",
			    "safety_concern",
			    "outside_role",
			    "something_else",
			  ],
			  "CHAT_REPORT_REASON_LABELS": {
			    "contact_details": "Asked for contact details, or to talk elsewhere",
			    "harassment": "Harassment or bullying",
			    "money": "Asked for money, or tried to sell",
			    "outside_role": "Acted outside their role",
			    "safety_concern": "Worried about their safety",
			    "sexual_content": "Sexual content",
			    "something_else": "Something else",
			  },
			  "CHAT_REPORT_TEXT_MAX_CHARS": 1000,
			  "CHAT_RESTRICTION_DAYS": {
			    "day": 1,
			    "month": 30,
			    "week": 7,
			  },
			  "COMPANION_FALLBACK_NAME": "Ember",
			  "CREDIT_PACKS": {
			    "xolace_credits_1200": 1200,
			    "xolace_credits_240": 240,
			    "xolace_credits_3600": 3600,
			  },
			  "CRISIS_RESOURCES_KIND": "crisis_resources",
			  "DICTATION_BIT_RATE": 32000,
			  "DICTATION_MAX_TAKE_MS": 180000,
			  "DISPLAY_NAME_MAX_CODE_POINTS": 30,
			  "ERROR_CODES": {
			    "accountInactive": "account_inactive",
			    "announcementChanged": "announcement_changed",
			    "announcementDeleted": "announcement_deleted",
			    "chatAskCooldown": "decline_cooldown",
			    "chatAskSelf": "own_profile",
			    "chatBanned": "banned",
			    "chatBlocked": "blocked",
			    "chatEditTooLate": "edit_too_late",
			    "chatEmpty": "empty",
			    "chatEnded": "ended",
			    "chatIdempotencyConflict": "IDEMPOTENCY_CONFLICT",
			    "chatLocked": "locked",
			    "chatMessageUnavailable": "message_unavailable",
			    "chatMoved": "chat_moved",
			    "chatNotAnEmoji": "not_an_emoji",
			    "chatNotFound": "chat_not_found",
			    "chatNotLive": "not_live",
			    "chatNotRateable": "not_rateable",
			    "chatNotReportable": "not_reportable",
			    "chatNotTaking": "not_taking",
			    "chatOnlyXolacer": "only_xolacer",
			    "chatPendingLimit": "pending_limit",
			    "chatQuoteUnavailable": "quote_unavailable",
			    "chatReadOnly": "read_only",
			    "chatRequestGone": "chat_request_gone",
			    "chatResting": "resting",
			    "chatRestricted": "restricted",
			    "chatSeekerLimit": "seeker_limit",
			    "chatTooLong": "too_long",
			    "chatWrongAccount": "wrong_account",
			    "chatXolacerFull": "xolacer_full",
			    "chatXolacerLeft": "xolacer_left",
			    "entryUnread": "entry_unread",
			    "giftAlreadyClaimed": "gift_already_claimed",
			    "giftCancelled": "gift_cancelled",
			    "giftCodeUnknown": "gift_code_unknown",
			    "giftOwn": "gift_own",
			    "giftPlusActive": "gift_plus_active",
			    "giftSignatureTooLong": "gift_signature_too_long",
			    "invalidPieceTitle": "invalid_piece_title",
			    "memoryCorrectionNeverLearn": "memory_correction_never_learn",
			    "memoryCorrectionRefused": "memory_correction_refused",
			    "memoryItemGone": "memory_item_gone",
			    "memoryTopicRefused": "memory_topic_refused",
			    "notAuthenticated": "not_authenticated",
			    "plusRequired": "plus_required",
			    "profileNotFound": "profile_not_found",
			    "rateLimited": "rate_limited",
			    "reflectionRateLimited": "reflection_rate_limited",
			    "safeguardRejected": "content_policy_violation",
			    "swapLimitReached": "swap_limit_reached",
			    "swapNotAllowed": "swap_not_allowed",
			    "uploadNotFound": "upload_not_found",
			    "userNotFound": "user_not_found",
			    "xolacerOnly": "not_a_xolacer",
			    "xolacerProfileIncomplete": "xolacer_profile_incomplete",
			    "xolacerProfileMissing": "xolacer_profile_missing",
			    "xolacerProfileTooLong": "xolacer_profile_too_long",
			    "xolacerTooManyTags": "xolacer_too_many_tags",
			  },
			  "ESCALATION_ACTION_LABELS": {
			    "crisis_line_presented": "Crisis line shown",
			    "help_card_not_shown": "Help card not shown",
			    "resources_shown": "Support resources shown",
			    "session_redirected": "Session redirected",
			    "warm_handoff_offered": "Warm handoff offered",
			  },
			  "ESCALATION_NOTES_MAX": 2000,
			  "ESCALATION_SOURCE_LABELS": {
			    "chat": "Chat",
			    "gift": "Gift",
			    "kit": "Support kit",
			    "letter": "Letter",
			    "piece": "Piece",
			    "session": "Session",
			    "telegram": "Telegram",
			  },
			  "ESCALATION_TRIGGER_LABELS": {
			    "crisis_keywords": "Crisis keywords",
			    "explicit_crisis_language": "Explicit crisis language",
			    "implicit_risk_language": "Implicit risk language",
			    "pattern_escalation": "Pattern across sessions",
			    "reported_concern": "Someone in the chat is worried",
			    "user_requested": "Asked for help",
			  },
			  "EVENT_PROMPT_CARRY_MS": 604800000,
			  "EXERCISE_MAX_SWAPS": 2,
			  "FEEDBACK_MAX_CHARS": 1000,
			  "GIFT_CODE_ALPHABET": "23456789ABCDEFGHJKMNPQRSTUVWXYZ",
			  "GIFT_CODE_GROUP": 4,
			  "GIFT_CODE_LENGTH": 8,
			  "GIFT_NAME_MAX_CHARS": 40,
			  "GIFT_NOTE_MAX_CHARS": 200,
			  "GIFT_PRODUCTS": {
			    "xolace_gift_credits_1200": {
			      "credits": 1200,
			      "kind": "credits",
			    },
			    "xolace_gift_credits_240": {
			      "credits": 240,
			      "kind": "credits",
			    },
			    "xolace_gift_credits_3600": {
			      "credits": 3600,
			      "kind": "credits",
			    },
			    "xolace_gift_plus_month": {
			      "kind": "plus_month",
			    },
			  },
			  "GOODWILL_MAX_CREDITS": 3600,
			  "GOODWILL_REASON_MAX_CHARS": 500,
			  "INTAKE_MAX_SELECTIONS": 3,
			  "KIT_CAMPUSES": [
			    "KNUST",
			    "University of Ghana",
			    "Ashesi University",
			  ],
			  "KIT_CONSENT_VERSIONS": [
			    "shelf.v1",
			  ],
			  "KIT_COVER_KEYS": [
			    "dawn",
			    "ember",
			    "fern",
			    "dusk",
			    "clay",
			    "stone",
			  ],
			  "KIT_LIMITS": {
			    "firstNameMaxChars": 30,
			    "forWhenMaxChars": 140,
			    "itemFieldMaxChars": 200,
			    "itemsMax": 8,
			    "itemsMin": 3,
			    "nameMaxChars": 40,
			    "needsMax": 3,
			    "needsMin": 1,
			    "noteMaxChars": 280,
			    "stepMaxChars": 140,
			    "stepsMax": 6,
			  },
			  "KIT_NUMBERS": {
			    "bandsTo": 50,
			    "from": 5,
			  },
			  "KIT_PARTNER_LIMITS": {
			    "keptAtMaxChars": 200,
			    "nameMaxChars": 60,
			  },
			  "KIT_REPORT": {
			    "delistingsToPause": 3,
			    "dueMs": 259200000,
			    "emailMaxChars": 254,
			    "noteMaxChars": 500,
			    "pauseWindowMs": 7776000000,
			    "seriousDueMs": 86400000,
			  },
			  "KIT_REPORT_REASONS": {
			    "child_safety": "Child safety",
			    "dangerous_advice": "Dangerous advice",
			    "eating_disorders": "Eating disorders",
			    "harassment": "Harassment",
			    "medical_claims": "Medical claims",
			    "private_info": "Someone's private information",
			    "self_harm": "Suicide or self-harm",
			    "something_else": "Something else",
			  },
			  "KIT_REVIEW": {
			    "appealNoteMaxChars": 500,
			    "dueMs": 259200000,
			    "noteMaxChars": 500,
			    "rulesVersion": "1",
			  },
			  "KIT_REVIEW_REASONS": {
			    "content_gone": "Something it opens isn't on Xolace any more",
			    "eating_disorders": "It touches on eating disorders in a way we can't share",
			    "extreme_cold": "It uses extreme cold, like an ice bath",
			    "fasting": "It's about fasting or eating less",
			    "health_claim": "It promises a health result, or says therapy or treatment",
			    "medication": "It's about starting, stopping or changing medication",
			    "names_condition": "It names a health condition as what it helps with",
			    "names_person": "It names or points to someone",
			    "self_harm": "It touches on suicide or self-harm in a way we can't share",
			    "something_else": "Something else, in the note",
			    "substances": "It uses supplements, herbs, alcohol, drugs or caffeine as a fix",
			  },
			  "KIT_SERIOUS_REPORT_REASONS": [
			    "self_harm",
			    "eating_disorders",
			    "dangerous_advice",
			    "child_safety",
			  ],
			  "KIT_SHELF_LIMITS": {
			    "kitsPerRail": 10,
			    "lineMaxChars": 80,
			    "needLabelMaxChars": 24,
			    "titleMaxChars": 40,
			  },
			  "KIT_TAKEDOWN_REASONS": {
			    "child_safety": "It puts children or teens at risk",
			    "eating_disorders": "It touches on eating disorders in a way we can't share",
			    "illegal": "It's against the law, or helps someone break it",
			    "self_harm": "It touches on suicide or self-harm in a way we can't share",
			  },
			  "KIT_TIMER_MINUTES": {
			    "max": 120,
			    "min": 1,
			  },
			  "KIT_WATCH": {
			    "crisisWithinHours": 24,
			    "heavierPeople": 3,
			  },
			  "KIT_WHY_REASONS": {
			    "child_safety": "It puts children or teens at risk",
			    "content_gone": "Something it opens isn't on Xolace any more",
			    "eating_disorders": "It touches on eating disorders in a way we can't share",
			    "extreme_cold": "It uses extreme cold, like an ice bath",
			    "fasting": "It's about fasting or eating less",
			    "health_claim": "It promises a health result, or says therapy or treatment",
			    "illegal": "It's against the law, or helps someone break it",
			    "medication": "It's about starting, stopping or changing medication",
			    "names_condition": "It names a health condition as what it helps with",
			    "names_person": "It names or points to someone",
			    "self_harm": "It touches on suicide or self-harm in a way we can't share",
			    "something_else": "Something else, in the note",
			    "substances": "It uses supplements, herbs, alcohol, drugs or caffeine as a fix",
			  },
			  "LETTER_MAX_CHARS": 500,
			  "LETTER_MIN_CHARS": 40,
			  "LIBRARY_HELPED_FLOOR": 15,
			  "MAX_PENDING_REQUESTS": 2,
			  "MEMORY_BACKFILL_MAX_NAMED_USERS": 500,
			  "MEMORY_CORRECTION_MAX_CHARS": 280,
			  "MEMORY_TOPIC_MAX_CHARS": 120,
			  "OPENING_QUESTION_MAX_CHARS": 120,
			  "PIECE_CEILING_MINUTES_MAX": 50000,
			  "PIECE_CREDITS_PER_MINUTE": 100,
			  "PIECE_DESCRIPTION_MAX_CHARS": 1000,
			  "PIECE_LENGTHS_S": [
			    30,
			    60,
			    120,
			    180,
			  ],
			  "PIECE_LINE_MAX_CHARS": 200,
			  "PIECE_LYRICS_MAX_CHARS": 3000,
			  "PIECE_NOTICE_TYPES": [
			    "piece_ready",
			    "piece_failed",
			  ],
			  "PIECE_SECTIONS_MAX": 8,
			  "PIECE_SECTION_LINES_MAX": 16,
			  "PIECE_SECTION_NAME_MAX_CHARS": 40,
			  "PIECE_SECTION_STYLES_MAX": 5,
			  "PIECE_SECTION_WEIGHT_MAX": 4,
			  "PIECE_STYLES_MAX": 8,
			  "PIECE_STYLE_MAX_CHARS": 60,
			  "PIECE_TITLE_MAX_CHARS": 60,
			  "PRESENCE_HEARTBEAT_MS": 30000,
			  "PRESENCE_ROOM": "app",
			  "PRODUCT_FEEDBACK_KIND_LABELS": {
			    "bug": "Problem",
			    "concern": "Concern",
			    "flag": "Flag",
			    "general": "Other",
			    "idea": "Idea",
			  },
			  "QUOTE_REPLY_MAX_CHARS": 500,
			  "REFINEMENT_MAX_TURNS": 2,
			  "REFLECTION_INPUT_MAX_CHARS": 5000,
			  "REFLECTION_MAX_TEXTURES": 4,
			  "RETENTION_KEEPS_LONGER": [
			    "6_months",
			    "1_year",
			    "indefinite",
			  ],
			  "STREAK_MILESTONES": [
			    7,
			    30,
			    100,
			  ],
			  "STREAK_MILESTONE_EVERY": 100,
			  "TALK_CREDITS_PER_MINUTE": 60,
			  "TALK_DEMO_LINE_MAX_CHARS": 1000,
			  "TALK_FALLBACK_VOICE": "vesper",
			  "TALK_MIN_TO_START": 120,
			  "TELEGRAM_LINK_TTL_MS": 900000,
			  "VOICE_SLUGS": [
			    "sage",
			    "wren",
			    "vesper",
			    "ash",
			  ],
			  "WEEKS_BACK_MAX": 52,
			  "XOLACER_BIO_MAX_CHARS": 160,
			  "XOLACER_NAME_MAX_CHARS": 40,
			}
		`);
	});

	it("names the same voices as the validator and the ElevenLabs cast", () => {
		expect(sortedLiterals(voiceSlugValidator)).toEqual([...VOICE_SLUGS].sort());
		expect(Object.keys(VOICE_CATALOG).sort()).toEqual([...VOICE_SLUGS].sort());
		expect(isVoiceSlug("vesper")).toBe(true);
		expect(isVoiceSlug("toString")).toBe(false);
		expect(isVoiceSlug(undefined)).toBe(false);
	});

	it("orders every stored retention tier", () => {
		expect(sortedLiterals(dataRetentionPreferenceValidator)).toEqual(
			[...RETENTION_KEEPS_LONGER].sort()
		);
		expect(retentionShortens("indefinite", "6_months")).toBe(true);
		expect(retentionShortens("6_months", "1_year")).toBe(false);
	});
});

describe("app versions (required update)", () => {
	it("orders versions part by part, a missing part as 0", () => {
		expect(compareAppVersions("1.18.0", "1.20.0")).toBeLessThan(0);
		expect(compareAppVersions("1.20.0", "1.20")).toBe(0);
		expect(compareAppVersions("1.20.1", "1.20")).toBeGreaterThan(0);
		expect(compareAppVersions("1.9.0", "1.10.0")).toBeLessThan(0);
		expect(compareAppVersions("2", "1.99.99")).toBeGreaterThan(0);
		expect(compareAppVersions("1.20.0-beta", "1.20.0")).toBe(0);
	});
});

describe("an announcement's words and links", () => {
	const words = (...links: Parameters<typeof announcementRuns>[1]) =>
		announcementRuns("Go here or there.", links).map(({ link, words: said }) =>
			link ? [said, link.kind] : said
		);
	const here = { end: 7, start: 3, url: "https://xolace.app" };
	const there = { end: 16, start: 11, url: "xolace://letters" };

	it("cuts the text where each link starts and ends", () => {
		expect(words(here, there)).toEqual([
			"Go ",
			["here", "web"],
			" or ",
			["there", "screen"],
			".",
		]);
		expect(words()).toEqual(["Go here or there."]);
		expect(announcementRuns("", [])).toEqual([]);
	});

	it("leaves words plain where a link can't be read or doesn't fit", () => {
		const plain = ["Go here or there."];
		expect(words({ ...here, url: "javascript:alert(1)" })).toEqual(plain);
		expect(words({ end: 7, start: 3 })).toEqual(plain);
		expect(words({ ...here, end: 99 })).toEqual(plain);
		expect(words({ ...here, end: 3 })).toEqual(plain);
		expect(words(here, { ...there, start: 5 })).toEqual([
			"Go ",
			["here", "web"],
			" or there.",
		]);
	});
});

describe("the kit review rules", () => {
	it("are the version every decision records, and give every reason a rule", () => {
		expect(reviewRules).toContain(`\nVersion: ${KIT_REVIEW.rulesVersion}\n`);
		for (const reason of Object.keys({
			...KIT_REVIEW_REASONS,
			...KIT_TAKEDOWN_REASONS,
		})) {
			expect(reviewRules).toContain(`\`${reason}\``);
		}
	});
});

describe("openingTimeAt", () => {
	it("starts the morning at 4, the afternoon at 12 and the evening at 17", () => {
		const hours = [0, 3, 4, 11, 12, 16, 17, 23];
		expect(hours.map(openingTimeAt)).toEqual([
			"evening",
			"evening",
			"morning",
			"morning",
			"afternoon",
			"afternoon",
			"evening",
			"evening",
		]);
	});
});
