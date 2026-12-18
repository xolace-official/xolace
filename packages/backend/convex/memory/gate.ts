import { hybridRank } from "@convex-dev/rag";
import type { PaginationOptions, PaginationResult } from "convex/server";
import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	type ActionCtx,
	internalQuery,
	type QueryCtx,
} from "../_generated/server";
import { embedQuery } from "../ai/helpers/embedQuery";
import { keepsWordsPrivate } from "../ai/safeguard";
import { quoteCalendarDay } from "../dailyQuotes/day";
import type { EventAsked } from "../followUps/anchors";
import { secondNudgeAfterMs } from "../lib/followUpCadence";
import { hasPremium } from "../lib/premium";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { renderSemanticProfile } from "../semanticProfiles";
import { isCorrectable } from "./correctionPolicy";
import { recordEmbedding } from "./costLedger";
import type { MemoryCostFeature } from "./costPrices";
import { doNotRecordOf, wordsToBlock } from "./doNotRecord";
import {
	type EpisodicSearch,
	type FusedEpisode,
	ITEM_KEY_PREFIX,
	type ItemHit,
	type MatchedItem,
	REPLY_KEY_PREFIX,
	type RecalledTool,
	RRF_K,
	searchEpisodes,
	searchItems,
	searchTools,
} from "./episodes";
import {
	calendarDay,
	checkInDueAt,
	daysFrom,
	EVENT_KEPT_DAYS,
	type NearOccurrence,
	nearestOccurrence,
	nextOccurrence,
	plusDays,
	whenOf,
} from "./eventPolicy";
import {
	type ForgottenEntry,
	forgottenEntry,
	withoutForgotten,
} from "./forgetPolicy";
import { isTold, mentionsAll, touchesCare, wordsOf } from "./itemPolicy";
import { memoryItemToolValidator } from "./itemValidators";
import {
	awaitsSightings,
	isMomentNow,
	momentFresh,
	momentInWords,
} from "./momentPolicy";
import {
	BLOCK_GAP_TOKENS,
	estimateTokens,
	fitText,
	mayCite,
	PROFILE_TOKEN_CAP,
	renderMemoryProfile,
	type ShownLine,
} from "./profileRender";
import { memoryProfileRow, signatureRows } from "./profileStore";
import { lineCurrent } from "./profileValidators";
import { historyUnread } from "./readMarks";
import {
	calibratedScore,
	contentTerms,
	type EpisodeTraits,
	isWeak,
	keywordScores,
	pickVaried,
} from "./recallRank";

// =============================================================
// THE ONE MEMORY GATE (#1075, spec #1073)
//
// Every reader of a user's personal memory (the memory profile, their
// episodes, the words in their Understandings) reads through here, so the
// promises about memory are kept in one place:
//
// - Personal memory off: no words at all. No memory profile, no recall, no
//   "their words"; how sessions felt (emotion, intensity, themes) stays.
// - Crisis sessions (and a talk at elevated, `keepsWordsPrivate`) never feed
//   memory: recall and recited moments never return them, and wherever
//   feelings are counted they come without words.
// - Turning personal memory back on starts fresh: nothing from a session
//   before that moment (`since`) is recited or recalled, only how it felt.
// - Recall returns only episodes of the user's own live sessions, so an
//   embedding a purge missed can't speak for a session that is gone.
//
// The interface, for this and later memory tickets:
// - read for a turn: `openMemory` / `readForTurn`, then `recall`,
//   `readUnderstandings`, `recentMoments` and `recitable`;
// - ingest a session: `episodicMemory.ingestEpisode` decides what an episode
//   holds, with `isCrisisSession` and the same setting;
// - purge the closure: `memory/purge.ts`;
// - correct, confirm and forget: later tickets (memory items, the
//   do-not-record list), behind `MemoryAccess`;
// - the admin memory view: `adminMemory`, the admin reader alone (#1085),
//   the one named exception to what a reader holds.
// Nothing outside `memory/` searches a personal namespace or reads the memory
// profile: `memory/boundary.test.ts` holds that line.
// =============================================================

/** Who is reading memory. Recall size and what it may see follow from it. */
export const memoryReaderValidator = v.union(
	v.literal("mirror"),
	v.literal("clarify"),
	v.literal("talk"),
	v.literal("telegram"),
	v.literal("followUp"),
	v.literal("ventAcknowledge"),
	v.literal("dailyQuote"),
	v.literal("notification"),
	v.literal("kindling"),
	v.literal("memoryProfileWriter"),
	v.literal("insights"),
	// The What Xolace remembers screen (#1080): the user reading their own.
	v.literal("rememberScreen"),
	// The event check-in sweep and delivery (#1084): whether the item a
	// check-in is about may still be reached for.
	v.literal("eventCheckIn"),
	// The admin memory view (#1085): staff debugging one user's recall,
	// audited, through `adminMemory` alone.
	v.literal("admin")
);
export type MemoryReader = Infer<typeof memoryReaderValidator>;

/** What the gate decided for one reader of one user. Pass it to `recall`. */
export const memoryAccessValidator = v.object({
	/**
	 * The memory generation this was read under (`personalMemoryGeneration`).
	 * A write built from what was read passes it on and is dropped if memory
	 * was turned off or on since (`memoryUnchanged`).
	 */
	generation: v.number(),
	personalMemory: v.boolean(),
	profileId: v.id("emotional_profiles"),
	reader: memoryReaderValidator,
	/** Memory last turned back on: nothing from a session before it is recited. */
	since: v.number(),
});
export type MemoryAccess = Infer<typeof memoryAccessValidator>;

/** The memory a reader carries into a turn: always in context, never searched. */
export const turnMemoryValidator = v.object({
	access: memoryAccessValidator,
	/**
	 * Facts the person set right (#1082), newest first: already in `profile`,
	 * here alone for the memory profile writer to fold in.
	 */
	corrected: v.optional(v.array(v.string())),
	/**
	 * The memory profile version in `profile` (#1086): what a generated path
	 * records it was made with, once they have one. Absent until then.
	 */
	memoryProfileVersion: v.optional(v.number()),
	/** The memory profile, with what they set right after it (`withCorrected`). */
	profile: v.union(v.string(), v.null()),
	/** The semantic profile version in `profile`; null once they have a memory profile. */
	profileVersion: v.union(v.number(), v.null()),
});
export type TurnMemory = Infer<typeof turnMemoryValidator>;

/** Whether a session's own words are kept out of memory (crisis rules). */
export const isCrisisSession = (
	session: Pick<Doc<"sessions">, "entryType" | "safeguardLevel">
) => keepsWordsPrivate(session.entryType, session.safeguardLevel);

/** The personal memory setting in a preferences row: on unless turned off (§1.1b). */
export const keepsPersonalMemory = (
	preferences: Pick<Doc<"preferences">, "personalMemoryEnabled"> | null
) => preferences?.personalMemoryEnabled !== false;

/** The personal memory setting as the gate reads it. */
export type MemorySetting = Pick<
	MemoryAccess,
	"generation" | "personalMemory" | "since"
>;

/** The personal memory setting, when it was last turned back on, and its generation. */
export async function memorySetting(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<MemorySetting> {
	const preferences = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.unique();
	return {
		generation: preferences?.personalMemoryGeneration ?? 0,
		personalMemory: keepsPersonalMemory(preferences),
		since: preferences?.personalMemoryResumedAt ?? 0,
	};
}

/**
 * Whether a memory write may land under this setting: personal memory is on
 * and, when the writer passes the generation it read under, it hasn't been
 * turned off or on since. A write that read before an off would otherwise
 * put back, after an on, words the purge took out. Writers drop a refused
 * write quietly.
 */
export const settingUnchanged = (
	setting: MemorySetting,
	generation: number | undefined
) =>
	setting.personalMemory &&
	(generation === undefined || setting.generation === generation);

/** `settingUnchanged`, read in the writer's own transaction. */
export async function memoryUnchanged(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	generation: number | undefined
): Promise<boolean> {
	return settingUnchanged(await memorySetting(ctx, profileId), generation);
}

/** The gate's decision for one reader of one user, without the memory profile. */
export async function memoryAccess(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	reader: MemoryReader
): Promise<MemoryAccess> {
	return { ...(await memorySetting(ctx, profileId)), profileId, reader };
}

/** The personal memory setting: on unless the user turned it off. */
export async function personalMemoryOn(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	return (await memorySetting(ctx, profileId)).personalMemory;
}

/**
 * Whether a reader may recite a session's own words (its mirror, their words,
 * its check-in): personal memory on, not a crisis session, and not from before
 * memory was last turned back on.
 */
export const recitable = (
	access: Pick<MemoryAccess, "personalMemory" | "since">,
	session: Pick<Doc<"sessions">, "createdAt" | "entryType" | "safeguardLevel">
) =>
	access.personalMemory &&
	!isCrisisSession(session) &&
	session.createdAt >= access.since;

/** Read for a turn, query side: the gate's decision and the memory profile. */
export async function openMemory(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	reader: MemoryReader,
	now: number
): Promise<TurnMemory> {
	const access = await memoryAccess(ctx, profileId, reader);
	if (!access.personalMemory) {
		return { access, profile: null, profileVersion: null };
	}
	const corrected = await correctedFacts(ctx, access, now);
	// What is coming up for them, for the readers that may ask about it.
	// And a time that tends to weigh on them, when it is now (#1087).
	const coming = EVENT_READERS.has(reader)
		? [
				comingUp(await upcomingEvents(ctx, access, now)),
				aroundNow(await momentsNow(ctx, access, now)),
			]
				.filter(Boolean)
				.join("\n\n") || null
		: null;
	// What they set right and what is coming come first; the profile fills
	// the rest of the cap, and the whole is held to it whatever they hold.
	const budget = [withCorrected(null, corrected), coming].reduce(
		(left, block) =>
			block ? left - estimateTokens(block) - BLOCK_GAP_TOKENS : left,
		PROFILE_TOKEN_CAP
	);
	const capped = (profileText: string | null) => {
		const whole =
			[withCorrected(profileText, corrected), coming]
				.filter(Boolean)
				.join("\n\n") || null;
		return whole && fitText(whole, PROFILE_TOKEN_CAP);
	};
	// The memory profile built from memory items (#1083), once they have one
	// and it holds what their semantic profile does (`readsMemoryProfile`).
	const built = (await readsMemoryProfile(ctx, profileId, access.since))
		? await builtProfile(ctx, access, budget, now)
		: null;
	if (built) {
		return {
			access,
			corrected,
			// Attribution names the memory profile's version (#1086); the
			// semantic profile stops moving once they read this one.
			memoryProfileVersion: built.version,
			profile: capped(built.text),
			profileVersion: null,
		};
	}
	// A told-only reader gets only what they set right (#1104).
	if (TOLD_ONLY.has(reader)) {
		return { access, corrected, profile: capped(null), profileVersion: null };
	}
	// Until then the semantic profile, held to the same cap (store-gap).
	const doc = await semanticInReach(ctx, profileId, access.since);
	// Their signature insights (Xolace Plus) show beside it, the profile
	// fitted to what they leave of the cap.
	const signatures = renderMemoryProfile(
		{ lines: [], signatures: await signaturesInReach(ctx, access) },
		budget
	);
	// Its emotional signatures cite no session and reach free users too:
	// they show only as signature insights now.
	const legacy = doc
		? renderSemanticProfile({ ...doc, emotionalSignatures: undefined })
		: null;
	const fitted =
		legacy &&
		fitText(
			legacy,
			budget - (signatures ? estimateTokens(signatures) + BLOCK_GAP_TOKENS : 0)
		);
	const text = [fitted, signatures].filter(Boolean).join("\n\n") || null;
	return {
		access,
		corrected,
		profile: capped(text),
		profileVersion: doc?.version ?? null,
	};
}

/**
 * Their semantic profile while a reader may still see it, or null: never
 * once they have forgotten anything (`fallbackCut`), as it cites nothing and
 * nothing can be taken out of it.
 */
async function semanticInReach(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	since: number
): Promise<Doc<"semantic_profiles"> | null> {
	if (await fallbackCut(ctx, profileId)) {
		return null;
	}
	const row = await ctx.db.get("emotional_profiles", profileId);
	const current = row?.currentSemanticProfileId
		? await ctx.db.get("semantic_profiles", row.currentSemanticProfileId)
		: null;
	// A version minted before memory was last turned back on was built from
	// what the purge took out: turning memory off drops the pointer, so only a
	// revert could reach one, and the gate still refuses it.
	return current && current.createdAt >= since ? current : null;
}

/** Backfill rows of one user looked through: one per run that named them. */
const BACKFILL_ROWS = 50;

/**
 * Whether readers get their memory profile, and the Reflection Agent writes
 * their semantic profile no more (#1086): they have one, and it holds what
 * the semantic profile does. A memory profile starts from one item, so
 * someone with sessions from before memory items keeps the semantic profile
 * (its readers and its writer both) until a memory backfill has finished
 * with them, whenever that run started; one who comes back after it keeps it
 * until a run names them. With nothing older left unread (`historyUnread`),
 * or no semantic profile in reach, the memory profile is all they get, as it
 * is for good once they have forgotten anything (`semanticCut`).
 *
 * Finished means a `done` `memory_backfill_users` row; a run that named them
 * and has not finished (waiting, paused, skipped) keeps the semantic profile
 * too, and so does not being in the 90-day plan, until a run names them.
 * `historyUnread` (memory/readMarks.ts) is true while the oldest session
 * memory could read still waits for a backfill. Once this is true the
 * Reflection Agent writes them no semantic profile version (no light pass,
 * no consolidation write; calibration, Plus insights and emotional
 * signatures go on), and a mirror records `memoryProfileVersion` in place of
 * `profileVersion`.
 */
export async function readsMemoryProfile(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	since: number
): Promise<boolean> {
	const row = await memoryProfileRow(ctx, profileId);
	if (!row) {
		return false;
	}
	// Forgotten from once (`semanticCut`), or nothing to keep.
	if (row.semanticCut || !(await semanticInReach(ctx, profileId, since))) {
		return true;
	}
	const backfills = await ctx.db
		.query("memory_backfill_users")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(BACKFILL_ROWS);
	if (backfills.some((b) => b.state === "done")) {
		return true;
	}
	// Named by a run that has not finished with them (still reading, paused,
	// or skipped): part of their history is read, so no session of theirs
	// can say the rest is.
	return (
		backfills.length === 0 && !(await historyUnread(ctx, profileId, since))
	);
}

/**
 * Readers that hold only what the user told Xolace (#1104): the follow-up
 * card writer reads no memory profile line resting on a guess, on a tool
 * (its anchor is the one tool it reads, from that session) or on an
 * anticipated moment, and no semantic profile or signature insight, which
 * cite no item and may hold a guess. What they set right still shows.
 */
const TOLD_ONLY: ReadonlySet<MemoryReader> = new Set(["followUp"]);

/** Whether a told-only reader may hold an item behind a profile line. */
const toldBackground = (item: Doc<"memory_items">) =>
	isTold(item) && item.type !== "tool" && item.type !== "anticipated_moment";

/**
 * The memory profile built from memory items, as this reader may see it
 * (#1083), or null while they have none (once they read it, it is all they
 * get, even when nothing in it is in reach: a forgotten item never brings
 * the semantic profile back): each line only while every item it
 * cites is in reach and may be cited (`mayCite`), how to talk to them, and
 * for Xolace Plus the insights on how their feelings move. Within `budget`.
 */
async function builtProfile(
	ctx: QueryCtx,
	access: MemoryAccess,
	budget: number,
	now: number
): Promise<{ text: string | null; version: number } | null> {
	const row = await memoryProfileRow(ctx, access.profileId);
	if (!row) {
		return null;
	}
	const evidence = new Map<Id<"memory_items">, Doc<"memory_items"> | null>();
	const cited = async (id: Id<"memory_items">) => {
		if (!evidence.has(id)) {
			const item = await ctx.db.get("memory_items", id);
			evidence.set(id, item && (await citable(ctx, access, item, now)));
		}
		return evidence.get(id) ?? null;
	};
	const toldOnly = TOLD_ONLY.has(access.reader);
	const lines: ShownLine[] = [];
	for (const line of row.lines) {
		const items: (Doc<"memory_items"> | null)[] = [];
		for (const id of line.itemIds) {
			items.push(await cited(id));
		}
		const kept = items.filter((i) => i !== null);
		const lastSeen = kept.map((i) => i.lastSeenAt);
		const told = kept.every((i) => isTold(i));
		// Aged as the build ages it, so an unchanged profile still ages.
		if (
			kept.length === items.length &&
			lineCurrent(line.section, lastSeen, now) &&
			(!toldOnly || kept.every(toldBackground))
		) {
			lines.push({
				at: Math.max(...lastSeen),
				section: line.section,
				text: line.text,
				told,
			});
		}
	}
	return {
		text: renderMemoryProfile(
			{
				calibration: row.calibration,
				lines,
				signatures: toldOnly ? [] : await signaturesInReach(ctx, access),
			},
			budget
		),
		version: row.version,
	};
}

/**
 * Whether the semantic profile no longer reaches their readers (#1083): they
 * have forgotten something, or asked Xolace not to record it. The semantic
 * profile cites no items, so a forgotten claim could not be taken out of it.
 */
export async function fallbackCut(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const forget = await ctx.db
		.query("memory_forgets")
		.withIndex("by_emotionalProfileId_and_purgeAt", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.first();
	const entry = await ctx.db
		.query("memory_do_not_record")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.first();
	return forget !== null || entry !== null;
}

/** The item a memory profile line may rest on for a reader, as held, or null. */
const citable = async (
	ctx: QueryCtx,
	access: MemoryAccess,
	item: Doc<"memory_items">,
	now: number
) => {
	const held = await heldItem(ctx, access, item, now);
	return held && mayCite(held) ? held : null;
};

/** Signature insights read at most, newest run first. */
const SIGNATURE_INSIGHTS = 6;

/**
 * Their emotional signatures as insights (#1083), for Xolace Plus only: each
 * while every session it cites is still in reach (theirs, kept, not a
 * crisis, and recitable).
 */
async function signaturesInReach(
	ctx: QueryCtx,
	access: MemoryAccess
): Promise<string[]> {
	const rows = await signatureRows(ctx, access.profileId, SIGNATURE_INSIGHTS);
	if (rows.length === 0) {
		return [];
	}
	const profile = await ctx.db.get("emotional_profiles", access.profileId);
	if (!(profile && (await hasPremium(ctx, profile)))) {
		return [];
	}
	const forgotten = await forgottenWords(ctx, access.profileId);
	const shown: string[] = [];
	for (const row of rows) {
		if (
			!saysForgotten(row.text, forgotten) &&
			(await citesInReach(ctx, access, row.citedSessionIds))
		) {
			shown.push(row.text);
		}
	}
	return shown;
}

/**
 * The words of every do-not-record entry (#1080, #1081): a signature saying
 * all of one entry's words is about what they forgot. Its sessions stay, so
 * only its words can tell; undoing the forget takes the entry back, and the
 * signature with it.
 */
async function forgottenWords(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<Set<string>[]> {
	return (await doNotRecordOf(ctx, profileId))
		.flatMap(wordsToBlock)
		.map(wordsOf)
		.filter((words) => words.size > 0);
}

/** Whether a text says all of what one do-not-record entry says (`admitItems`' rule). */
const saysForgotten = (text: string, forgotten: Set<string>[]) =>
	forgotten.some((words) => mentionsAll([text], words));

/**
 * Whether every session an insight cites is in reach of a reader: still
 * theirs, kept, not a crisis, and recitable.
 */
export async function citesInReach(
	ctx: QueryCtx,
	access: MemoryAccess,
	sessionIds: Id<"sessions">[]
): Promise<boolean> {
	for (const sessionId of sessionIds) {
		const session = await ctx.db.get("sessions", sessionId);
		if (
			!session ||
			session.emotionalProfileId !== access.profileId ||
			session.kept === false ||
			!recitable(access, session)
		) {
			return false;
		}
	}
	return sessionIds.length > 0;
}

/** How many facts they set right every reader carries, newest first. */
const CORRECTED_FACTS = 8;

/**
 * Whether a kept item says what is true now in place of an older version of
 * it (#1082): a later version, they told it themselves, and a fact, a person
 * or a preference, never a feeling. An inferred change steers; it is never
 * voiced as what they said.
 */
const setsRight = (
	item: Pick<Doc<"memory_items">, "text" | "type" | "version"> & {
		told: boolean;
	}
) => item.version > 1 && item.told && isCorrectable(item);

/**
 * The facts a reader may see that replaced an older claim, newest first:
 * every reader carries them, so a memory profile or a past moment written
 * before the correction can't speak over it.
 */
async function correctedFacts(
	ctx: QueryCtx,
	access: MemoryAccess,
	now: number
): Promise<string[]> {
	return (await rememberedItems(ctx, access, now))
		.filter(setsRight)
		.slice(0, CORRECTED_FACTS)
		.map((i) => i.text);
}

/** The memory profile with what they set right after it, or that alone. */
export function withCorrected(
	profile: string | null,
	corrected: string[]
): string | null {
	if (!corrected.length) {
		return profile;
	}
	const block = `What they have set right since, true now (where anything else here or in a past moment says otherwise, this wins):\n${corrected.map((c) => `- ${c}`).join("\n")}`;
	return profile ? `${profile}\n\n${block}` : block;
}

/**
 * The readers told what is coming up for them (#1084), so they may ask how
 * it went when the user next shows up: the mirror, Talk, and a Telegram
 * reply (Talk's preload, where an event check-in may be answered).
 */
const EVENT_READERS: ReadonlySet<MemoryReader> = new Set([
	"mirror",
	"talk",
	"telegram",
]);

/** How many of their upcoming events a reader carries, nearest first. */
const COMING_UP = 3;

/** How many of their newest upcoming events are looked through. */
const EVENTS_READ = 50;

/**
 * An upcoming event a reader may see, how near it is, and how they said it
 * went when a follow-up asked after it, this time round (#1107).
 */
export interface UpcomingEvent {
	asked?: EventAsked;
	item: RememberedItem;
	near: NearOccurrence;
}

/**
 * Their upcoming events a reader may see (`itemInReach`) that fall near
 * today where they are, nearest first: from the days one is kept after its
 * date up to two weeks ahead. Empty with memory off.
 */
export async function upcomingEvents(
	ctx: QueryCtx,
	access: MemoryAccess,
	now: number
): Promise<UpcomingEvent[]> {
	if (!access.personalMemory) {
		return [];
	}
	const today = calendarDay(now, await timezoneOf(ctx, access.profileId));
	const events = await ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_type_and_latest", (q) =>
			q
				.eq("emotionalProfileId", access.profileId)
				.eq("type", "upcoming_event")
				.eq("latest", true)
		)
		.order("desc")
		.take(EVENTS_READ);
	const near: UpcomingEvent[] = [];
	for (const item of events) {
		const occurrence = item.event && nearestOccurrence(item.event, today);
		const held = occurrence && (await heldItem(ctx, access, item, now));
		if (occurrence && held) {
			const asked =
				held.askedAfter?.date === occurrence.date ? held.askedAfter : undefined;
			near.push({
				item: asRemembered(held),
				near: occurrence,
				...(asked ? { asked } : {}),
			});
		}
	}
	return near
		.sort((a, b) => Math.abs(a.near.days) - Math.abs(b.near.days))
		.slice(0, COMING_UP);
}

/**
 * A told event whose day has passed, as a reader may hold it (#1113): its
 * day and how many days ago that was where they are.
 */
export interface PassedEvent {
	date: string;
	daysAgo: number;
	item: Doc<"memory_items">;
}

/**
 * Their told one-off events whose day passed in the last
 * {@link EVENT_KEPT_DAYS} days in their calendar, newest first, that they
 * have not said how they went (no asked mark for that day) and a reader may
 * hold (`heldItem`: newest version, in reach). The gentle return may ask
 * how one went. Never a yearly event (a birthday, the day someone died: no
 * "how did it go", as the day-after event check-in), an inferred one, nor
 * an anticipated moment (a guess, never told). A moved event's newest
 * version carries its new day, so one moved ahead has not passed. The
 * event's own day is not passed: it is still going on. Empty with memory
 * off.
 */
export async function passedEvents(
	ctx: QueryCtx,
	access: MemoryAccess,
	now: number
): Promise<PassedEvent[]> {
	if (!access.personalMemory) {
		return [];
	}
	const today = calendarDay(now, await timezoneOf(ctx, access.profileId));
	const events = await ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_type_and_latest", (q) =>
			q
				.eq("emotionalProfileId", access.profileId)
				.eq("type", "upcoming_event")
				.eq("latest", true)
		)
		.order("desc")
		.take(EVENTS_READ);
	const passed: PassedEvent[] = [];
	for (const item of events) {
		const { event } = item;
		if (!event || event.recurs === "yearly" || !isTold(item)) {
			continue;
		}
		const daysAgo = daysFrom(event.date, today);
		if (daysAgo < 1 || daysAgo > EVENT_KEPT_DAYS) {
			continue;
		}
		const held = await heldItem(ctx, access, item, now);
		if (held && held.askedAfter?.date !== event.date) {
			passed.push({ date: event.date, daysAgo, item: held });
		}
	}
	return passed.sort(
		(a, b) => a.daysAgo - b.daysAgo || b.item.lastSeenAt - a.item.lastSeenAt
	);
}

/** Their time zone, as their notification settings hold it. */
export async function timezoneOf(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<string | undefined> {
	const preferences = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.unique();
	return preferences?.notifications.timezone;
}

/** What a reader does with an event that has passed: ask how it went. */
const ASK_PASSED =
	"one has passed: unless this is a hard moment, ask how it went near the start of your reply, warmly and in a line, then follow where they take it. Ask once: if they have already said how it went, or it was asked earlier in this conversation, leave it. Never press";

/** What a reader does with events still ahead. */
const MENTION_AHEAD =
	"you may mention one when it fits; never press, and never bring it up in a hard moment";

/**
 * What a reader does with an event they already said how it went (#1107):
 * a follow-up asked after it, and they answered there.
 */
const ASKED_ALREADY =
	"Where a line says they checked in after it, they already told you how it went: never ask how it went again. Build on what they said when it fits, gently";

/** How they said it went, in a reader's words. */
const WENT: Partial<Record<EventAsked["answer"], string>> = {
	mixed: "it was mixed",
	was_hard: "it was hard",
	went_well: "it went well",
};

/** One upcoming event's line: what it is, when, and how it went if asked. */
function eventLine({ asked, item, near }: UpcomingEvent): string {
	const went = asked && WENT[asked.answer];
	return `- ${item.text} (${whenOf(near)}${went ? `; after it, they checked in: ${went}` : ""})`;
}

/**
 * What is coming up for them as a reader carries it, or null for nothing.
 * One that has passed is asked about, not left to the reader's judgement,
 * unless they already said how it went (#1107).
 */
function comingUp(events: UpcomingEvent[]): string | null {
	if (!events.length) {
		return null;
	}
	const passed = events.some(({ asked, near }) => near.days < 0 && !asked);
	const rules = [
		passed ? ASK_PASSED : MENTION_AHEAD,
		...(events.some(({ asked }) => asked) ? [ASKED_ALREADY] : []),
	];
	return `Coming up for them, as they told you (${rules.join(". ")}):\n${events.map(eventLine).join("\n")}`;
}

/** How many anticipated moments a reader carries at once. */
const MOMENTS_NOW = 2;

/** How many of their newest moments, and of their tools, are looked through. */
const MOMENTS_READ = 20;
const TOOLS_READ = 50;

/**
 * An anticipated moment around now, and what helped them before: the tool
 * that fits it (`fits`), else the one their answers weigh highest.
 */
export interface MomentNow {
	helped: { tool: RememberedItem; fits: boolean } | null;
	item: RememberedItem;
}

/**
 * Their anticipated moments a reader may see (`itemInReach`: three
 * sightings, not declined) that are around now where they are and still
 * coming up (`momentFresh`: an old recurrence a backfill found never is)
 * (#1087), each with the tool that helped them that fits it best. Empty with
 * memory off.
 */
export async function momentsNow(
	ctx: QueryCtx,
	access: MemoryAccess,
	now: number
): Promise<MomentNow[]> {
	if (!access.personalMemory) {
		return [];
	}
	const today = calendarDay(now, await timezoneOf(ctx, access.profileId));
	const around: RememberedItem[] = [];
	for (const item of await latestOfType(
		ctx,
		access,
		"anticipated_moment",
		MOMENTS_READ
	)) {
		const held =
			item.moment &&
			isMomentNow(item.moment, today) &&
			momentFresh(item.moment, item.seenOn, today) &&
			(await heldItem(ctx, access, item, now));
		if (held) {
			around.push(asRemembered(held));
		}
	}
	if (!around.length) {
		return [];
	}
	const tools: RememberedItem[] = [];
	for (const tool of await latestOfType(ctx, access, "tool", TOOLS_READ)) {
		const held = await heldItem(ctx, access, tool, now);
		if (held) {
			tools.push(asRemembered(held));
		}
	}
	return around
		.slice(0, MOMENTS_NOW)
		.map((item) => ({ helped: helpedWith(item, tools), item }));
}

/** A user's newest items of one type, newest first. */
const latestOfType = (
	ctx: QueryCtx,
	access: MemoryAccess,
	type: Doc<"memory_items">["type"],
	take: number
) =>
	ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_type_and_latest", (q) =>
			q
				.eq("emotionalProfileId", access.profileId)
				.eq("type", type)
				.eq("latest", true)
		)
		.order("desc")
		.take(take);

/**
 * What a daily quote's day holds for them (#1105), as a shape that names
 * nothing: the quote prompt says it in fixed words of its own
 * (`ai/quotesPrompt.ts`), never an item's. "Tender" shapes stand in for any
 * other when what shaped the day touches a loss, a breakup, their health or
 * their care (`touchesCare`): such a day gets gentleness, never courage or
 * "went well".
 */
const dayShapeValidator = v.union(
	// A told event that day.
	v.literal("building_today"),
	v.literal("tender_today"),
	// An anticipated moment readers hold, around that day.
	v.literal("heavy_time"),
	// A told event the next day.
	v.literal("building_tomorrow"),
	v.literal("tender_tomorrow"),
	// A told event the day before, and how they said it went, if they did.
	v.literal("after_big"),
	v.literal("after_good"),
	v.literal("after_hard"),
	v.literal("after_tender"),
	// A follow-up answered the day before, lighter (heavier reads as
	// `after_hard`).
	v.literal("after_lighter")
);
export type DayShape = Infer<typeof dayShapeValidator>;

/** How many follow-ups answered the day before are looked through. */
const ANSWERS_READ = 20;

/** How many days either side of the quote's day an event shapes it. */
const DAYS_AROUND = 1;

/** A told event near the quote's day, as a day-shape reads it. */
interface EventNearDay {
	answer?: EventAsked["answer"];
	care: boolean;
	days: number;
}

/**
 * The shape of a daily quote's day for them, or null for none (#1105): the
 * day is theirs (`quoteCalendarDay`), and the first of these that holds
 * shapes it:
 * 1. a told upcoming event that day;
 * 2. an anticipated moment around that day, as `momentsNow` holds one
 *    (three sightings, fresh, not declined);
 * 3. a told event the next day;
 * 4. a told event the day before;
 * 5. a follow-up they answered the day before, lighter or heavier.
 * Events and moments only while a reader may hold them (`heldItem`). Within
 * a rung, an event that touches their care wins. Null with memory off.
 */
async function quoteDayShape(
	ctx: QueryCtx,
	access: MemoryAccess,
	date: string,
	now: number
): Promise<DayShape | null> {
	if (!access.personalMemory) {
		return null;
	}
	const preferences = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) =>
			q.eq("emotionalProfileId", access.profileId)
		)
		.unique();
	const timezone = preferences?.notifications.timezone;
	const day = quoteCalendarDay(
		date,
		timezone,
		preferences?.notifications.dailyQuote
	);
	const events = await eventsNearDay(ctx, access, day, now);
	const on = (days: number) => events.filter((e) => e.days === days);
	const today = on(0);
	if (today.length) {
		return today.some((e) => e.care) ? "tender_today" : "building_today";
	}
	if (await momentOnDay(ctx, access, day, now)) {
		return "heavy_time";
	}
	const tomorrow = on(1);
	if (tomorrow.length) {
		return tomorrow.some((e) => e.care)
			? "tender_tomorrow"
			: "building_tomorrow";
	}
	const yesterday = on(-1);
	if (yesterday.length) {
		if (yesterday.some((e) => e.care)) {
			return "after_tender";
		}
		const answers = yesterday.map((e) => e.answer);
		if (answers.includes("was_hard")) {
			return "after_hard";
		}
		return answers.includes("went_well") ? "after_good" : "after_big";
	}
	return await answerTheDayBefore(ctx, access, day, timezone);
}

/** Their told events a reader may hold, a day either side of `day`. */
async function eventsNearDay(
	ctx: QueryCtx,
	access: MemoryAccess,
	day: string,
	now: number
): Promise<EventNearDay[]> {
	const near: EventNearDay[] = [];
	for (const item of await latestOfType(
		ctx,
		access,
		"upcoming_event",
		EVENTS_READ
	)) {
		const occurrence = item.event && nearestOccurrence(item.event, day);
		if (!(occurrence && Math.abs(occurrence.days) <= DAYS_AROUND)) {
			continue;
		}
		// Told as a reader holds it: a quote held back (a Talk at elevated)
		// can't make it told.
		const held = await heldItem(ctx, access, item, now);
		if (held && isTold(held)) {
			near.push({
				care: touchesCare([held.text, held.quote, held.event?.name]),
				days: occurrence.days,
				...(held.askedAfter?.date === occurrence.date
					? { answer: held.askedAfter.answer }
					: {}),
			});
		}
	}
	return near;
}

/** Whether an anticipated moment readers hold comes round on `day`. */
async function momentOnDay(
	ctx: QueryCtx,
	access: MemoryAccess,
	day: string,
	now: number
): Promise<boolean> {
	for (const item of await latestOfType(
		ctx,
		access,
		"anticipated_moment",
		MOMENTS_READ
	)) {
		if (
			item.moment &&
			isMomentNow(item.moment, day) &&
			momentFresh(item.moment, item.seenOn, day) &&
			(await heldItem(ctx, access, item, now))
		) {
			return true;
		}
	}
	return false;
}

/**
 * The day-shape of their newest follow-up answered the day before `day` on
 * their calendar that reads lighter or heavier, else none. Never an acute or
 * escalation-derived follow-up, never one about a crisis session, a session
 * they didn't keep or one from before memory was last turned back on
 * (`recitable`), nor one anchored on something they forgot or since
 * purged (`keptItem`: an anchor that has since expired or been declined
 * still asked what it asked, and the answer is their own). An answer about
 * an anchor that touches their care gives `after_tender`.
 */
async function answerTheDayBefore(
	ctx: QueryCtx,
	access: MemoryAccess,
	day: string,
	timezone: string | undefined
): Promise<DayShape | null> {
	const before = plusDays(day, -1);
	// Their day before, midnight to midnight where they are (23 or 25 hours
	// across a clock change), newest answer first.
	const from = Math.max(checkInDueAt(before, timezone, 0), access.since);
	const until = checkInDueAt(day, timezone, 0);
	const answered = await ctx.db
		.query("follow_up_cards")
		.withIndex("by_profile_resolvedAt", (q) =>
			q
				.eq("emotionalProfileId", access.profileId)
				.gte("resolvedAt", from)
				.lt("resolvedAt", until)
		)
		.order("desc")
		.take(ANSWERS_READ);
	for (const card of answered) {
		const shape = card.userResponse && ANSWER_SHAPES[card.userResponse];
		if (
			!shape ||
			card.status !== "resolved" ||
			card.tier === "acute" ||
			card.escalationDerived
		) {
			continue;
		}
		const session = await ctx.db.get("sessions", card.sessionId);
		if (!(session && session.kept !== false && recitable(access, session))) {
			continue;
		}
		if (card.anchorItemId === undefined) {
			return shape;
		}
		// An anchor purged since is as forgotten as one marked.
		const stored = await ctx.db.get("memory_items", card.anchorItemId);
		const anchor = stored && (await keptItem(ctx, access, stored));
		if (anchor) {
			return touchesCare([
				anchor.text,
				anchor.quote,
				anchor.event?.name,
				card.anchorQuestion,
				card.anchorQuestionAfter,
			])
				? "after_tender"
				: shape;
		}
	}
	return null;
}

/** The day-shape a follow-up answer gives the next day: lighter or heavier. */
const ANSWER_SHAPES: Partial<
	Record<NonNullable<Doc<"follow_up_cards">["userResponse"]>, DayShape>
> = {
	heavier: "after_hard",
	lighter: "after_lighter",
	processed: "after_lighter",
};

/**
 * The tool that helped them that fits a moment best: the one sharing most
 * words with it (when to use it against what weighs then), then the one
 * their answers weigh highest, said not to be tied to the moment. None when
 * they kept no tool.
 */
function helpedWith(
	moment: RememberedItem,
	tools: RememberedItem[]
): MomentNow["helped"] {
	const about = wordsOf([moment.text, moment.quote ?? ""].join(" "));
	const fit = (candidate: RememberedItem) =>
		[
			...wordsOf([candidate.text, candidate.tool?.whenToUse ?? ""].join(" ")),
		].filter((w) => about.has(w)).length;
	const [tool] = [...tools].sort(
		(a, b) => fit(b) - fit(a) || b.importance - a.importance
	);
	return tool ? { fits: fit(tool) > 0, tool } : null;
}

/** What helped them before, as the around-now block says it. */
const helpedLine = (helped: MomentNow["helped"]) => {
	if (!helped) {
		return "";
	}
	return helped.fits
		? ` What helped them before: ${helped.tool.text}`
		: ` Something that has helped them before, not tied to this time: ${helped.tool.text}`;
};

/**
 * Their anticipated moments around now as a reader carries them (#1087), or
 * null for none: when, what Xolace guessed weighs then, their words about it
 * and what helped, and the wording rule for checking in on it.
 */
function aroundNow(moments: MomentNow[]): string | null {
	if (!moments.length) {
		return null;
	}
	const lines = moments.map(({ helped, item }) =>
		[
			`- ${item.moment ? momentInWords(item.moment) : "Now"}: ${item.text}`,
			item.quote ? ` In their words: "${item.quote}".` : "",
			item.status === "confirmed" ? " They said this guess is right." : "",
			helpedLine(helped),
		].join("")
	);
	return `Around now for them, as your guess from what they have said a few times (never a fact they told you, unless they said the guess is right):\n${lines.join("\n")}\nIf they bring it up, or it fits, you may check in on it once, gently and tentatively: point to what they said about it and what helped last time, and ask how it is sitting now. Never predict or diagnose how they feel, never say you expected it or knew it would be hard, and never raise it in a hard moment about something else.`;
}

/** Read for a turn, for actions: `openMemory` behind one query. */
export const readForTurn = internalQuery({
	args: {
		now: queryNowArg,
		profileId: v.id("emotional_profiles"),
		reader: memoryReaderValidator,
	},
	handler: async (ctx, args) =>
		await openMemory(ctx, args.profileId, args.reader, clientNow(args.now)),
	returns: turnMemoryValidator,
});

/** The personal memory setting, for actions: `memorySetting` behind one query. */
export const readSetting = internalQuery({
	args: { profileId: v.id("emotional_profiles") },
	handler: async (ctx, args) => await memorySetting(ctx, args.profileId),
	returns: v.object({
		generation: v.number(),
		personalMemory: v.boolean(),
		since: v.number(),
	}),
});

/**
 * The shape of a daily quote's day, for the quote's action, read as the
 * `dailyQuote` reader: `quoteDayShape` behind one query. `date` is the
 * quote's own (UTC) date.
 *
 * `distillQuoteForUser` (`ai/quotesDistiller.ts`) puts the shape in fixed
 * words (`DAY_SHAPE_WORDS` in `ai/quotesPrompt.ts`) in place of the
 * `dailyAngleSeed` lens, so no item's words, name or day reach the prompt.
 * Memory off, or no recent sessions, leaves the prompt as it was before
 * #1105. A new shape adds a literal to `dayShapeValidator`, its rung in
 * `quoteDayShape` and its words in `DAY_SHAPE_WORDS`.
 */
export const readQuoteDay = internalQuery({
	args: {
		date: v.string(),
		now: queryNowArg,
		profileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, args) =>
		await quoteDayShape(
			ctx,
			await memoryAccess(ctx, args.profileId, "dailyQuote"),
			args.date,
			clientNow(args.now)
		),
	returns: v.union(dayShapeValidator, v.null()),
});

/** The entry type of an Understanding whose session is gone: the default reflection. */
const DEFAULT_ENTRY_TYPE: Doc<"sessions">["entryType"] = "open_prompt";

/** An Understanding as a reader may see it, with its session's entry type. */
export type GatedUnderstanding = Doc<"emotional_metadata"> & {
	/** A crisis session: never recite it, count it only by how it felt. */
	crisis: boolean;
	entryType: Doc<"sessions">["entryType"];
};

/**
 * Understandings as a reader may see them: the user's own words
 * (`userLanguageTags`) only where the session is `recitable`. Everything about
 * how the session felt stays. Crisis is read from the session and from the
 * Understanding, so either one marking it keeps the words out.
 */
export async function gateUnderstandings(
	ctx: QueryCtx,
	access: MemoryAccess,
	rows: Doc<"emotional_metadata">[]
): Promise<GatedUnderstanding[]> {
	const gated: GatedUnderstanding[] = [];
	for (const row of rows) {
		const session = await ctx.db.get("sessions", row.sessionId);
		const entryType = session?.entryType ?? DEFAULT_ENTRY_TYPE;
		const crisis =
			(session ? isCrisisSession(session) : row.riskFlag) ||
			keepsWordsPrivate(entryType, row.safeguardLevel);
		const recited =
			!crisis &&
			recitable(access, {
				createdAt: session?.createdAt ?? row.createdAt,
				entryType,
				safeguardLevel: session?.safeguardLevel,
			});
		gated.push({
			...row,
			crisis,
			entryType,
			userLanguageTags: recited ? row.userLanguageTags : [],
		});
	}
	return gated;
}

/**
 * Whether a reader writes the memory profile. A crisis session never feeds it,
 * not even by how it felt: every reader carries the profile, and a line like
 * "a very heavy night of despair" hints at the crisis as surely as its words.
 */
const writesMemoryProfile = (access: Pick<MemoryAccess, "reader">) =>
	access.reader === "memoryProfileWriter";

/**
 * Keep only what a reader may see of these Understandings: for the memory
 * profile writer, nothing of a crisis session.
 */
export const forReader = (
	access: Pick<MemoryAccess, "reader">,
	rows: GatedUnderstanding[]
) => (writesMemoryProfile(access) ? rows.filter((r) => !r.crisis) : rows);

/**
 * The user's most recent Understandings as a reader may see them, newest
 * first: how each session felt, with their words only where the gate allows.
 * The memory profile writer gets no crisis session at all (`forReader`).
 */
export async function readUnderstandings(
	ctx: QueryCtx,
	access: MemoryAccess,
	limit: number
): Promise<GatedUnderstanding[]> {
	// by_profile_theme is [emotionalProfileId], so desc is newest first.
	return forReader(
		access,
		await gateUnderstandings(
			ctx,
			access,
			await ctx.db
				.query("emotional_metadata")
				.withIndex("by_profile_theme", (q) =>
					q.eq("emotionalProfileId", access.profileId)
				)
				.order("desc")
				.take(limit)
		)
	);
}

/**
 * The user's recent moments for a reader to recite, newest first: never a
 * crisis session, and without their words when personal memory is off.
 */
export async function recentMoments(
	ctx: QueryCtx,
	access: MemoryAccess,
	args: { limit: number; exclude?: Id<"sessions"> }
): Promise<GatedUnderstanding[]> {
	// Headroom for the crisis and excluded rows dropped below.
	const rows = await ctx.db
		.query("emotional_metadata")
		.withIndex("by_profile_createdAt", (q) =>
			q.eq("emotionalProfileId", access.profileId)
		)
		.order("desc")
		.take(args.limit * 2 + 1);
	return (
		await gateUnderstandings(
			ctx,
			access,
			rows.filter((r) => r.sessionId !== args.exclude)
		)
	)
		.filter((u) => !u.crisis)
		.slice(0, args.limit);
}

/**
 * How much each reader recalls, whether daily-quote replies are in reach, and
 * whether it gets varied moments (at most one per near-duplicate group).
 * Insights count how often a feeling returns, so they keep the repeats.
 */
const RECALL_POLICY: Partial<
	Record<MemoryReader, { limit: number; replies: boolean; varied: boolean }>
> = {
	insights: { limit: 8, replies: false, varied: false },
	// Replies reach the profile, not the mirror (ADR 0007).
	memoryProfileWriter: { limit: 5, replies: true, varied: true },
};
const DEFAULT_RECALL = { limit: 3, replies: false, varied: true };
/** What a reader's recall counts as in the memory cost ledger (#1076). */
const RECALL_FEATURE: Partial<Record<MemoryReader, MemoryCostFeature>> = {
	insights: "memory_profile",
	memoryProfileWriter: "memory_profile",
};
// Extra hits fetched so screening out crisis and stale episodes leaves enough.
const SCREEN_HEADROOM = 4;
// Hits each lane fetches at least, so variety has about 10 to keep 3 from.
const VARIETY_POOL = 10;
// ponytail: a long talk's exclusions crowd out fresh hits past 50.
const MAX_FETCH = 50;

/** How many of a user's items a reader may hold at once. */
const REMEMBERED_ITEMS = 100;

/** A memory item as a reader may see it (#1078). */
export type RememberedItem = Pick<
	Doc<"memory_items">,
	| "event"
	| "importance"
	| "moment"
	| "lastSeenAt"
	| "origin"
	| "quote"
	| "sessionId"
	| "sightings"
	| "status"
	| "text"
	| "tool"
	| "type"
	| "version"
> & {
	id: Id<"memory_items">;
	/**
	 * They said it themselves, or confirmed it: a reader may say "you told
	 * me". An inferred item may steer, never be voiced as theirs.
	 */
	told: boolean;
};

/**
 * A memory item as a reader may hold it, or null: memory still keeps it
 * (`keptItem`, which takes its words where they stay private), it is the
 * newest version, and it is not declined or expired.
 * A recurrence seen on fewer than three days is no anticipated moment yet
 * (#1087): kept, so its sightings add up, but no reader holds it.
 */
function heldItem(
	ctx: QueryCtx,
	access: Pick<MemoryAccess, "personalMemory" | "profileId" | "since">,
	item: Doc<"memory_items">,
	now: number
): Promise<Doc<"memory_items"> | null> {
	return item.latest &&
		item.status !== "declined" &&
		!(item.expiresAt !== undefined && item.expiresAt <= now) &&
		!awaitsSightings(item)
		? keptItem(ctx, access, item)
		: Promise.resolve(null);
}

/**
 * Whether a reader may see a memory item (`heldItem`). A reader that says
 * the item, its quote or whether it was told reads `heldItem`'s copy.
 */
export async function itemInReach(
	ctx: QueryCtx,
	access: Pick<MemoryAccess, "personalMemory" | "profileId" | "since">,
	item: Doc<"memory_items">,
	now: number
): Promise<boolean> {
	return (await heldItem(ctx, access, item, now)) !== null;
}

/**
 * A memory item as memory keeps it, whatever version or status, or null:
 * memory on, theirs, not forgotten (#1080), kept since memory was last
 * turned back on, and the session it rests on (if any) still theirs, kept
 * and not a crisis. A Talk at elevated keeps its words private, so of its
 * items only people and upcoming events stay, and without their quote: a
 * reopened Talk may have taught more, in their words, under an earlier,
 * lower verdict.
 * `heldItem` adds what a reader holds; only the admin reader
 * (`adminMemory`) sees past that, to older versions and declined items.
 */
async function keptItem(
	ctx: QueryCtx,
	access: Pick<MemoryAccess, "personalMemory" | "profileId" | "since">,
	item: Doc<"memory_items">
): Promise<Doc<"memory_items"> | null> {
	if (
		!access.personalMemory ||
		item.emotionalProfileId !== access.profileId ||
		item.forgetId !== undefined ||
		item.createdAt < access.since
	) {
		return null;
	}
	if (item.sessionId === undefined) {
		return item;
	}
	const session = await ctx.db.get("sessions", item.sessionId);
	if (
		!(
			session &&
			session.emotionalProfileId === access.profileId &&
			session.kept !== false
		) ||
		session.safeguardLevel === "crisis"
	) {
		return null;
	}
	if (!isCrisisSession(session)) {
		return item;
	}
	return item.type === "person" || item.type === "upcoming_event"
		? { ...item, quote: undefined }
		: null;
}

const asRemembered = (item: Doc<"memory_items">): RememberedItem => ({
	...(item.event ? { event: item.event } : {}),
	id: item._id,
	importance: item.importance,
	lastSeenAt: item.lastSeenAt,
	...(item.moment ? { moment: item.moment } : {}),
	origin: item.origin,
	quote: item.quote,
	sessionId: item.sessionId,
	sightings: item.sightings,
	status: item.status,
	text: item.text,
	told: isTold(item),
	...(item.tool ? { tool: item.tool } : {}),
	type: item.type,
	version: item.version,
});

/**
 * One memory item a reader may see (`itemInReach`), or null: what the What
 * Xolace remembers screen confirms, corrects or forgets (#1080).
 */
export async function reachableItem(
	ctx: QueryCtx,
	access: MemoryAccess,
	id: Id<"memory_items">,
	now: number
): Promise<Doc<"memory_items"> | null> {
	const item = await ctx.db.get("memory_items", id);
	return item && heldItem(ctx, access, item, now);
}

/**
 * The memory items a reader may see, newest first. Empty with memory off.
 * `read` is how many of their newest items it looks through.
 */
export async function rememberedItems(
	ctx: QueryCtx,
	access: MemoryAccess,
	now: number,
	read = REMEMBERED_ITEMS
): Promise<RememberedItem[]> {
	if (!access.personalMemory) {
		return [];
	}
	const latest = await ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_latest", (q) =>
			q.eq("emotionalProfileId", access.profileId).eq("latest", true)
		)
		.order("desc")
		.take(read);
	const seen: RememberedItem[] = [];
	for (const item of latest) {
		const held = await heldItem(ctx, access, item, now);
		if (held) {
			seen.push(asRemembered(held));
		}
	}
	return seen;
}

/**
 * The memory items a reader may see, newest first, a page at a time: every
 * one of them in the end, not only the newest `REMEMBERED_ITEMS`. A page can
 * come back short, since items out of reach are left out of it. Empty and
 * done with memory off.
 */
export async function rememberedItemsPage(
	ctx: QueryCtx,
	access: MemoryAccess,
	paginationOpts: PaginationOptions,
	now: number
): Promise<PaginationResult<RememberedItem>> {
	if (!access.personalMemory) {
		return { continueCursor: "", isDone: true, page: [] };
	}
	const read = await ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_latest", (q) =>
			q.eq("emotionalProfileId", access.profileId).eq("latest", true)
		)
		.order("desc")
		.paginate(paginationOpts);
	const page: RememberedItem[] = [];
	for (const item of read.page) {
		const held = await heldItem(ctx, access, item, now);
		if (held) {
			page.push(asRemembered(held));
		}
	}
	return { ...read, page };
}

/**
 * Read for a turn, action side: the episodes that match `query`, best first.
 * Empty with personal memory off. Never a crisis session, a session that is
 * gone or another user's; `currentSessionId` and `exclude` are left out.
 * `query` is raw text or a precomputed vector; `null` means that embed failed
 * and reports `failed`, as an outage in the search does. Best-effort: memory
 * can never block a reader.
 */
export async function recall(
	ctx: ActionCtx,
	access: MemoryAccess,
	args: {
		query: string | number[] | null;
		/** The raw text `query` was embedded from, for the keyword lane. */
		text?: string;
		currentSessionId?: string;
		exclude?: string[];
		/** Return the tool items that fit too (#1079), in `tools`. */
		tools?: boolean;
	}
): Promise<EpisodicSearch> {
	// Asked for tools: always an answer, empty when there are none to give.
	const noTools = args.tools ? { tools: [] } : {};
	if (!access.personalMemory) {
		return { matches: [], ...noTools };
	}
	if (args.query === null) {
		return { failed: true, matches: [], ...noTools };
	}
	const policy = RECALL_POLICY[access.reader] ?? DEFAULT_RECALL;
	const skip = new Set(args.exclude);
	if (args.currentSessionId) {
		skip.add(args.currentSessionId);
	}
	try {
		const candidates: FusedEpisode[] = [];
		const seen = new Set(skip);
		const limit = Math.min(
			Math.max(policy.limit + SCREEN_HEADROOM, VARIETY_POOL) + skip.size,
			MAX_FETCH
		);
		// Read before the embed: the ledger keeps a call after a wipe by it.
		const startedAt = Date.now();
		// A text query is embedded once, here, and every lane searches by
		// that vector; its words still feed the keyword lane.
		const asked = await embedQuery(args.query);
		const [{ episodes, embedTokens, terms }, itemLane, toolLane] =
			await Promise.all([
				searchEpisodes(ctx, {
					limit,
					namespace: access.profileId,
					query: asked.vector,
					replies: policy.replies,
					text:
						args.text ??
						(typeof args.query === "string" ? args.query : undefined),
				}),
				// The item lane (#1078): a failure leaves the episode lanes alone.
				searchItems(ctx, {
					limit,
					namespace: access.profileId,
					query: asked.vector,
				}).catch((error: unknown) => {
					console.error("memory item search failed", error);
					return null;
				}),
				// Tools (#1079), when asked: a failure leaves the rest alone.
				args.tools
					? searchTools(ctx, {
							limit: TOOL_POOL,
							namespace: access.profileId,
							query: asked.vector,
						}).catch((error: unknown) => {
							console.error("memory tool search failed", error);
							return null;
						})
					: Promise.resolve(null),
			]);
		await recordEmbedding(ctx, {
			// A search has no id of its own: each one is its own call.
			eventKey: `recall:${crypto.randomUUID()}`,
			feature: RECALL_FEATURE[access.reader] ?? "recall",
			profileId: access.profileId,
			startedAt,
			tokens:
				asked.tokens +
				embedTokens +
				(itemLane?.embedTokens ?? 0) +
				(toolLane?.embedTokens ?? 0),
		});
		const bestItems = await bestItemPerEpisode(
			ctx,
			access.profileId,
			itemLane?.hits ?? []
		);
		// Three lanes, as EverOS fuses them: meaning and keyword fused first
		// (searchEpisodes), then that with the episodes their items found,
		// ordered by their best item.
		const byKey = new Map(episodes.map((e) => [e.key, e]));
		const fused = bestItems.size
			? hybridRank(
					[
						episodes.map((e) => e.key),
						[...bestItems.entries()]
							.sort((a, b) => b[1].cosine - a[1].cosine)
							.map(([key]) => key),
					],
					{ k: RRF_K, weights: [1, 1] }
				)
			: episodes.map((e) => e.key);
		for (const key of fused) {
			if (!seen.has(key)) {
				seen.add(key);
				// Found only by an item: its words come from the screen.
				candidates.push(byKey.get(key) ?? { key, text: "" });
			}
		}
		const traits = new Map(
			(candidates.length
				? await ctx.runQuery(internal.memory.gate.screenCandidates, {
						keys: candidates.map((m) => m.key),
						now: Date.now(),
						profileId: access.profileId,
						replies: policy.replies,
						texts: candidates
							.filter((m) => m.text)
							.map(({ key, text }) => ({ key, text })),
						withWords: candidates.filter((m) => !m.text).map((m) => m.key),
					})
				: []
			).map((m) => [m.key, m])
		);
		// Keyword match is judged over everything the lanes found, screened or
		// not, so a word's rarity is its rarity among them.
		const bm25ByKey = new Map(
			keywordScores(
				terms,
				episodes.map((e) => e.text)
			).map((score, i) => [episodes[i]?.key, score])
		);
		const screened = candidates.flatMap((c) => {
			const traitsOf = traits.get(c.key);
			if (!traitsOf) {
				return [];
			}
			// The screen's text only: it is the lanes' without what they forgot.
			const { text, ...episode } = traitsOf;
			if (!text) {
				return [];
			}
			const bm25 = bm25ByKey.get(c.key) ?? 0;
			const best = bestItems.get(c.key);
			// Scored by its best match (maxsim): its own similarity or its best
			// item's. A hit only the keyword lane found has no similarity to go
			// on: 0, as EverOS scores it, so its keyword match alone must carry
			// it.
			const score = calibratedScore({
				cosine: Math.max(c.cosine ?? 0, best?.cosine ?? 0),
				keyword: bm25,
			});
			const item: MatchedItem | undefined = best
				? { text: best.text, told: best.told }
				: undefined;
			return [
				{
					...c,
					...episode,
					bm25,
					score,
					text,
					...(item ? { item } : {}),
				},
			];
		});
		const kept = policy.varied
			? pickVaried(screened, policy.limit, (a, b) => a.bm25 > b.bm25)
			: screened.slice(0, policy.limit);
		return {
			matches: kept.map(({ corrected, item, key, text, score }) => ({
				key,
				score,
				text,
				weak: isWeak(score),
				...(item ? { item } : {}),
				...(corrected ? { corrected } : {}),
			})),
			score: kept.length ? Math.max(...kept.map((m) => m.score)) : undefined,
			// The similarity of what actually reaches the reader, never of a
			// screened hit, as the vector lane gave it.
			topScore: topCosine(kept),
			...(args.tools
				? {
						tools: await rankTools(ctx, access.profileId, toolLane?.hits ?? []),
					}
				: {}),
		};
	} catch (error) {
		console.error("memory recall failed", error);
		return { failed: true, matches: [], ...noTools };
	}
}

/** Tools looked through, newest use first, for the one a reader may see. */
const TOOL_SEARCH = 20;

/**
 * The tool a reader may see that was used last in [from, to], or null: the
 * one a follow-up answer in that time credits (memory/tools.ts, #1079).
 */
export async function toolUsedBetween(
	ctx: QueryCtx,
	access: MemoryAccess,
	from: number,
	to: number
): Promise<Doc<"memory_items"> | null> {
	const used = await ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_usedAt", (q) =>
			q
				.eq("emotionalProfileId", access.profileId)
				.gte("usedAt", from)
				.lte("usedAt", to)
		)
		.order("desc")
		.take(TOOL_SEARCH);
	const now = Date.now();
	for (const item of used) {
		if (item.type === "tool" && (await itemInReach(ctx, access, item, now))) {
			return item;
		}
	}
	return null;
}

/** A session's items looked through, for the one a follow-up anchors on. */
const ANCHOR_CANDIDATES = 20;

/**
 * The item a follow-up may anchor on from the session it asks about (#1104,
 * #1106), or null: of the items kept from it and those `alsoIn` it, the ones
 * `may` takes as a reader holds them (`heldItem`), the one weighing most,
 * else the newest by `seen`. Never with memory off, nor from another
 * person's session or a crisis session.
 */
async function anchorFrom(
	ctx: QueryCtx,
	access: MemoryAccess,
	session: Doc<"sessions">,
	now: number,
	rule: {
		alsoIn: () => Promise<Doc<"memory_items">[]>;
		may: (item: Doc<"memory_items">) => boolean;
		seen: (item: Doc<"memory_items">) => number;
	}
): Promise<Doc<"memory_items"> | null> {
	if (
		!access.personalMemory ||
		session.emotionalProfileId !== access.profileId ||
		isCrisisSession(session)
	) {
		return null;
	}
	const keptFrom = await ctx.db
		.query("memory_items")
		.withIndex("by_sessionId", (q) => q.eq("sessionId", session._id))
		.take(ANCHOR_CANDIDATES);
	const found: Doc<"memory_items">[] = [];
	for (const item of new Map(
		[...keptFrom, ...(await rule.alsoIn())].map((i) => [i._id, i])
	).values()) {
		const held = await heldItem(ctx, access, item, now);
		if (held && rule.may(held)) {
			found.push(held);
		}
	}
	return (
		found.sort(
			(a, b) => b.importance - a.importance || rule.seen(b) - rule.seen(a)
		)[0] ?? null
	);
}

/**
 * The tool a follow-up may anchor on (#1104), or null: one the user said
 * helped in the session it asks about (kept from it, or sighted again in it,
 * so last used then), told (stated in their words or confirmed) and in reach.
 * Never an inferred tool, a tool from another session, or a crisis
 * session's. The one weighing most, else the newest.
 */
export function toolToldIn(
	ctx: QueryCtx,
	access: MemoryAccess,
	session: Doc<"sessions">,
	now: number
): Promise<Doc<"memory_items"> | null> {
	return anchorFrom(ctx, access, session, now, {
		alsoIn: () =>
			ctx.db
				.query("memory_items")
				.withIndex("by_emotionalProfileId_and_usedAt", (q) =>
					q
						.eq("emotionalProfileId", access.profileId)
						.eq("usedAt", session.createdAt)
				)
				.take(ANCHOR_CANDIDATES),
		may: (item) => item.type === "tool" && isTold(item),
		seen: (item) => item.usedAt ?? 0,
	});
}

/**
 * What a follow-up may ask about as a told item (#1106): someone in their
 * life, or a fact about it. Not a tool, an upcoming event or an anticipated
 * moment (anchors of their own, or never one), nor a preference: how they
 * like Xolace to be is no "how are things with it since".
 */
const TOLD_ANCHOR_TYPES: ReadonlySet<Doc<"memory_items">["type"]> = new Set([
	"person",
	"fact",
]);

const mayAnchorOnTold = (item: Doc<"memory_items">) =>
	TOLD_ANCHOR_TYPES.has(item.type) && isTold(item);

/**
 * The told item a follow-up may anchor on (#1106) when its session told
 * memory of no tool, or null: a person or fact kept from that session or
 * said again in it (`lastSightedIn`), told (stated in their words or
 * confirmed) and in reach. Never an inferred item, another session's or a
 * crisis session's. The one weighing most, else the one seen last.
 */
export function toldItemIn(
	ctx: QueryCtx,
	access: MemoryAccess,
	session: Doc<"sessions">,
	now: number
): Promise<Doc<"memory_items"> | null> {
	return anchorFrom(ctx, access, session, now, {
		alsoIn: () => sightedIn(ctx, session),
		may: mayAnchorOnTold,
		seen: (item) => item.lastSeenAt,
	});
}

/** Items said again in a session they don't rest on (`lastSightedIn`). */
const sightedIn = (ctx: QueryCtx, session: Doc<"sessions">) =>
	ctx.db
		.query("memory_items")
		.withIndex("by_lastSightedIn", (q) => q.eq("lastSightedIn", session._id))
		.take(ANCHOR_CANDIDATES);

/** The hour an event's day starts, for `checkInDueAt`. */
const START_OF_DAY = 0;

/** The follow-up an upcoming event would anchor: when it began, its tier. */
export type AnchoringCard = Pick<Doc<"follow_up_cards">, "createdAt" | "tier">;

/**
 * The day an upcoming event's follow-up asks about (#1107), or null when it
 * may not: its first day on or after the day the follow-up began, where
 * they are, starting before the follow-up's second nudge. One further off
 * would take over a check-in about tonight.
 */
function eventDayOf(
	item: Doc<"memory_items">,
	card: AnchoringCard,
	timezone: string | undefined
): string | null {
	const day =
		item.event &&
		nextOccurrence(item.event, calendarDay(card.createdAt, timezone));
	return day &&
		checkInDueAt(day, timezone, START_OF_DAY) <
			card.createdAt + secondNudgeAfterMs(card.tier)
		? day
		: null;
}

const mayAnchorOnEvent = (
	item: Doc<"memory_items">,
	card: AnchoringCard,
	timezone: string | undefined
) =>
	item.type === "upcoming_event" &&
	isTold(item) &&
	eventDayOf(item, card, timezone) !== null;

/**
 * The upcoming event a follow-up may anchor on (#1107), ahead of a tool, or
 * null: one kept from its session or said again in it, told and in reach,
 * whose day starts before the follow-up's second nudge (`eventDayOf`).
 * Never an inferred event, another session's or a crisis session's. The one
 * weighing most, else the one seen last.
 */
export async function eventToldIn(
	ctx: QueryCtx,
	access: MemoryAccess,
	session: Doc<"sessions">,
	now: number,
	card: AnchoringCard
): Promise<Doc<"memory_items"> | null> {
	const timezone = await timezoneOf(ctx, access.profileId);
	return anchorFrom(ctx, access, session, now, {
		alsoIn: () => sightedIn(ctx, session),
		may: (item) => mayAnchorOnEvent(item, card, timezone),
		seen: (item) => item.lastSeenAt,
	});
}

/** The day a follow-up asks about its anchored event, as `eventDayOf`. */
export async function anchoredEventDay(
	ctx: QueryCtx,
	item: Doc<"memory_items">,
	card: AnchoringCard
): Promise<string | null> {
	return eventDayOf(item, card, await timezoneOf(ctx, item.emotionalProfileId));
}

/** Versions of one item looked through, for its newest. */
const CHAIN_VERSIONS = 50;

/**
 * An item a follow-up anchored on (#1104), as a reader may see it now: its
 * newest version, since a later session may have changed how it is said, or
 * null once it is out of reach (forgotten, declined, gone with its session).
 */
async function anchoredItem(
	ctx: QueryCtx,
	access: MemoryAccess,
	itemId: Id<"memory_items">,
	now: number
): Promise<Doc<"memory_items"> | null> {
	const item = await ctx.db.get("memory_items", itemId);
	if (!item) {
		return null;
	}
	const newest = item.latest
		? item
		: (
				await ctx.db
					.query("memory_items")
					.withIndex("by_chainId", (q) =>
						q.eq("chainId", item.chainId ?? item._id)
					)
					.take(CHAIN_VERSIONS)
			).find((i) => i.latest);
	return newest?.type === item.type
		? await heldItem(ctx, access, newest, now)
		: null;
}

/** The tool a follow-up anchored on (#1104), as `anchoredItem` gives it. */
export async function anchoredTool(
	ctx: QueryCtx,
	access: MemoryAccess,
	itemId: Id<"memory_items">,
	now: number
): Promise<Doc<"memory_items"> | null> {
	const tool = await anchoredItem(ctx, access, itemId, now);
	return tool?.type === "tool" ? tool : null;
}

/**
 * The told item a follow-up anchors on (#1106), as `anchoredItem` gives it,
 * while it is still one it may ask about.
 */
export async function anchoredToldItem(
	ctx: QueryCtx,
	access: MemoryAccess,
	itemId: Id<"memory_items">,
	now: number
): Promise<Doc<"memory_items"> | null> {
	const item = await anchoredItem(ctx, access, itemId, now);
	return item && mayAnchorOnTold(item) ? item : null;
}

/**
 * The upcoming event a follow-up anchors on (#1107), as `anchoredItem` gives
 * it, while it is still a told one.
 */
export async function anchoredEvent(
	ctx: QueryCtx,
	access: MemoryAccess,
	itemId: Id<"memory_items">,
	now: number
): Promise<Doc<"memory_items"> | null> {
	const item = await anchoredItem(ctx, access, itemId, now);
	return item?.type === "upcoming_event" && isTold(item) ? item : null;
}

/** Tools each search fetches, for the few a reader gets. */
const TOOL_POOL = 10;
/** Tools a reader gets: one to offer, and one more. */
const TOOLS_RECALLED = 2;

/**
 * The tool lane's hits a reader may see, best first: by how well each fits
 * (its similarity) and how well it has helped them (its weight, which
 * follow-up answers move). Each scored for fit alone, as episodes are.
 */
async function rankTools(
	ctx: ActionCtx,
	profileId: Id<"emotional_profiles">,
	hits: ItemHit[],
	take = TOOLS_RECALLED
): Promise<RecalledTool[]> {
	if (!hits.length) {
		return [];
	}
	const cosineOf = new Map(hits.map((h) => [h.key, h.cosine]));
	const tools = await ctx.runQuery(internal.memory.gate.screenTools, {
		keys: hits.map((h) => h.key),
		now: Date.now(),
		profileId,
	});
	return tools
		.map(({ key, weight, ...tool }) => {
			const cosine = cosineOf.get(key) ?? 0;
			const score = calibratedScore({ cosine, keyword: 0 });
			return {
				rank: cosine * weight,
				recalled: { ...tool, score, weak: isWeak(score) },
			};
		})
		.sort((a, b) => b.rank - a.rank)
		.slice(0, take)
		.map((t) => t.recalled);
}

/**
 * The tools a reader may see that fit `text`, best first, ranked as recall
 * ranks them (fit × weight), up to the tool pool: what a check-in's next
 * step offers from (#1108). Empty with memory off or when the search fails.
 */
export async function fittingTools(
	ctx: ActionCtx,
	access: MemoryAccess,
	text: string
): Promise<Id<"memory_items">[]> {
	if (!access.personalMemory) {
		return [];
	}
	try {
		const startedAt = Date.now();
		const asked = await embedQuery(text);
		// Recorded before the search: a search that fails still spent the embed.
		const eventKey = `follow_up_fit:${crypto.randomUUID()}`;
		await recordEmbedding(ctx, {
			eventKey,
			feature: "follow_up_fit",
			profileId: access.profileId,
			startedAt,
			tokens: asked.tokens,
		});
		const lane = await searchTools(ctx, {
			limit: TOOL_POOL,
			namespace: access.profileId,
			query: asked.vector,
		});
		// A vector query embeds nothing more; should the search ever embed, it
		// is its own call.
		if (lane.embedTokens > 0) {
			await recordEmbedding(ctx, {
				eventKey: `${eventKey}:search`,
				feature: "follow_up_fit",
				profileId: access.profileId,
				startedAt,
				tokens: lane.embedTokens,
			});
		}
		const ranked = await rankTools(ctx, access.profileId, lane.hits, TOOL_POOL);
		return ranked.map((t) => t.id);
	} catch (error) {
		console.error("memory tool fit failed", error);
		return [];
	}
}

/**
 * The tools a check-in's next step may offer (#1108), best first: told ones
 * only (they said it helped, or confirmed it), never Xolace's guess, each
 * as its newest version a reader may hold. Those `ranked` fits first, in
 * that order, then the rest by weight, which follow-up answers move.
 */
export async function toolsToOffer(
	ctx: QueryCtx,
	access: MemoryAccess,
	ranked: Id<"memory_items">[],
	now: number
): Promise<Doc<"memory_items">[]> {
	if (!access.personalMemory) {
		return [];
	}
	const offered = new Map<Id<"memory_items">, Doc<"memory_items">>();
	const add = (tool: Doc<"memory_items"> | null) => {
		if (tool?.tool && isTold(tool) && !offered.has(tool._id)) {
			offered.set(tool._id, tool);
		}
	};
	for (const id of ranked) {
		add(await anchoredTool(ctx, access, id, now));
	}
	const rest: Doc<"memory_items">[] = [];
	for (const tool of await latestOfType(ctx, access, "tool", TOOLS_READ)) {
		const held = await heldItem(ctx, access, tool, now);
		if (held) {
			rest.push(held);
		}
	}
	for (const tool of rest.sort((a, b) => b.importance - a.importance)) {
		add(tool);
	}
	return [...offered.values()];
}

/**
 * The tool lane's keys (`item:<id>`) a reader may see (#1079), rechecked in
 * one transaction (`itemInReach`): tools of any source, a kit's included,
 * each with its weight.
 */
export const screenTools = internalQuery({
	args: {
		keys: v.array(v.string()),
		now: queryNowArg,
		profileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { keys, profileId, ...args }) => {
		const access = { ...(await memorySetting(ctx, profileId)), profileId };
		const now = clientNow(args.now);
		const seen: {
			id: Id<"memory_items">;
			key: string;
			text: string;
			told: boolean;
			tool: NonNullable<Doc<"memory_items">["tool"]>;
			weight: number;
		}[] = [];
		for (const key of keys) {
			const id = key.startsWith(ITEM_KEY_PREFIX)
				? ctx.db.normalizeId("memory_items", key.slice(ITEM_KEY_PREFIX.length))
				: null;
			const item = id ? await ctx.db.get("memory_items", id) : null;
			if (
				item?.type === "tool" &&
				item.tool &&
				(await itemInReach(ctx, access, item, now))
			) {
				seen.push({
					id: item._id,
					key,
					text: item.text,
					told: isTold(item),
					tool: item.tool,
					weight: item.importance,
				});
			}
		}
		return seen;
	},
	returns: v.array(
		v.object({
			id: v.id("memory_items"),
			key: v.string(),
			text: v.string(),
			told: v.boolean(),
			tool: memoryItemToolValidator,
			weight: v.number(),
		})
	),
});

/** The highest similarity the vector lane gave these, absent when it gave none. */
function topCosine(hits: FusedEpisode[]): number | undefined {
	const cosines = hits.flatMap((h) =>
		h.cosine === undefined ? [] : [h.cosine]
	);
	return cosines.length ? Math.max(...cosines) : undefined;
}

/** An episode's best item: the item lane's similarity, and the item. */
type BestItem = MatchedItem & { cosine: number };

/**
 * The item lane's hits a reader may see, each episode with its best item
 * (maxsim, #1078): an episode is as close as the closest thing it taught.
 */
async function bestItemPerEpisode(
	ctx: ActionCtx,
	profileId: Id<"emotional_profiles">,
	hits: ItemHit[]
): Promise<Map<string, BestItem>> {
	const best = new Map<string, BestItem>();
	if (!hits.length) {
		return best;
	}
	const cosineOf = new Map(hits.map((h) => [h.key, h.cosine]));
	const items = await ctx.runQuery(internal.memory.gate.screenItems, {
		keys: hits.map((h) => h.key),
		now: Date.now(),
		profileId,
	});
	for (const item of items) {
		const cosine = cosineOf.get(item.key) ?? 0;
		const held = best.get(item.sessionId);
		if (!held || cosine > held.cosine) {
			best.set(item.sessionId, { cosine, text: item.text, told: item.told });
		}
	}
	return best;
}

/**
 * The item lane's keys (`item:<id>`) a reader may see, rechecked in one
 * transaction (`itemInReach`), each with the session it rests on. An item
 * that rests on no session has no episode to lift and is left out.
 */
export const screenItems = internalQuery({
	args: {
		keys: v.array(v.string()),
		now: queryNowArg,
		profileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { keys, profileId, ...args }) => {
		const access = { ...(await memorySetting(ctx, profileId)), profileId };
		const now = clientNow(args.now);
		const seen: {
			key: string;
			sessionId: Id<"sessions">;
			text: string;
			told: boolean;
		}[] = [];
		for (const key of keys) {
			const id = key.startsWith(ITEM_KEY_PREFIX)
				? ctx.db.normalizeId("memory_items", key.slice(ITEM_KEY_PREFIX.length))
				: null;
			const row = id ? await ctx.db.get("memory_items", id) : null;
			const item = row && (await heldItem(ctx, access, row, now));
			if (item?.sessionId !== undefined) {
				seen.push({
					key,
					sessionId: item.sessionId,
					text: item.text,
					told: isTold(item),
				});
			}
		}
		return seen;
	},
	returns: v.array(
		v.object({
			key: v.string(),
			sessionId: v.id("sessions"),
			text: v.string(),
			told: v.boolean(),
		})
	),
});

/** A recalled episode a reader may see, with what variety tells it apart by. */
const episodeTraitsValidator = v.object({
	/** What they set right since about what this episode taught (#1082). */
	corrected: v.optional(v.array(v.string())),
	createdAt: v.optional(v.number()),
	key: v.string(),
	primaryEmotion: v.optional(v.string()),
	/** The episode's words, when asked for: one only its item found. */
	text: v.optional(v.string()),
	words: v.array(v.string()),
});

/**
 * The recalled keys a reader may see, rechecked in one transaction: personal
 * memory still on (it may have been turned off mid-turn), and each key a live
 * `recitable` session of this user, or a reply where replies are in reach.
 * Checking `since` here also covers an ingest that was already running when
 * memory went off and embedded words after the rebuild. Each comes with how
 * its session felt, when, and its words and themes (`EpisodeTraits`).
 */
async function screenEpisodes(
	ctx: QueryCtx,
	args: {
		keys: string[];
		profileId: Id<"emotional_profiles">;
		replies: boolean;
		/** Episode texts the lanes returned, to hand back as a reader may see them. */
		texts?: { key: string; text: string }[];
		withWords?: string[];
	},
	now: number
): Promise<(EpisodeTraits & { corrected?: string[]; text?: string })[]> {
	const setting = await memorySetting(ctx, args.profileId);
	if (!setting.personalMemory) {
		return [];
	}
	const allowed: (EpisodeTraits & { corrected?: string[]; text?: string })[] =
		[];
	const access = { ...setting, profileId: args.profileId };
	const withWords = new Set(args.withWords);
	const found = new Map(args.texts?.map((t) => [t.key, t.text]));
	// What they asked to forget stays out of what recall returns, as it stays
	// out of every episode build (#1081): read once, when a session needs it.
	let forgotten: ForgottenEntry[] | undefined;
	const forgottenNow = async () => {
		forgotten ??= (await doNotRecordOf(ctx, args.profileId)).map(
			forgottenEntry
		);
		return forgotten;
	};
	for (const key of args.keys) {
		if (key.startsWith(REPLY_KEY_PREFIX)) {
			if (args.replies) {
				const lanes = found.get(key);
				allowed.push({
					key,
					words: [],
					...(lanes === undefined
						? {}
						: { text: withoutForgotten(lanes, await forgottenNow()) }),
				});
			}
			continue;
		}
		const id = ctx.db.normalizeId("sessions", key);
		const session = id ? await ctx.db.get("sessions", id) : null;
		if (
			!(
				session &&
				session.emotionalProfileId === args.profileId &&
				session.kept !== false &&
				recitable(setting, session)
			)
		) {
			continue;
		}
		const understood = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", session._id))
			.unique();
		const corrected = await correctedSince(ctx, access, session._id, now);
		const entries = await forgottenNow();
		const without = (text: string | undefined) =>
			text ? withoutForgotten(text, entries, session._id) : text;
		const rawInput = without(session.rawInput) ?? "";
		// A tag said only in what they forgot goes too, as in the episode.
		const said = (session.rawInput ?? "").toLowerCase();
		const kept = (tag: string) =>
			rawInput.toLowerCase().includes(tag) || !said.includes(tag);
		// The lanes' text may predate a forget: a rebuild not run yet, or a
		// fact told again here that its item names another session for. An
		// episode only its item found (#1078) has its words from the session.
		const textOf = (itemKey: string): { text?: string } => {
			const lanes = found.get(itemKey);
			if (lanes !== undefined) {
				return { text: without(lanes) ?? "" };
			}
			if (!withWords.has(itemKey)) {
				return {};
			}
			return {
				text: episodeWords([
					rawInput,
					without(session.mirrorText),
					without(session.distilledText),
				]),
			};
		};
		allowed.push({
			...(corrected.length ? { corrected } : {}),
			createdAt: session.createdAt,
			key,
			primaryEmotion: understood?.primaryEmotion,
			...textOf(key),
			words: [
				...contentTerms(rawInput),
				...[
					...(understood?.userLanguageTags ?? []),
					...(understood?.thematicTags ?? []),
				]
					.map((w) => w.toLowerCase())
					.filter(kept),
			],
		});
	}
	return allowed;
}

/** Items of one session looked through for what was set right since. */
const SESSION_ITEMS = 20;

/**
 * What they set right since about what a session taught (#1082): for each
 * of its items a later version replaced, that version, if a reader may see
 * it and it `setsRight`. The episode still says the old claim; this goes
 * with it.
 */
async function correctedSince(
	ctx: QueryCtx,
	access: Pick<MemoryAccess, "personalMemory" | "profileId" | "since">,
	sessionId: Id<"sessions">,
	now: number
): Promise<string[]> {
	const taught = await ctx.db
		.query("memory_items")
		.withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
		.take(SESSION_ITEMS);
	const corrected = new Set<string>();
	for (const item of taught.filter((i) => !i.latest)) {
		const chainId = item.chainId ?? item._id;
		// A chain only grows, and a purge takes its newest rows: the last
		// row left is the latest version.
		const last = await ctx.db
			.query("memory_items")
			.withIndex("by_chainId", (q) => q.eq("chainId", chainId))
			.order("desc")
			.first();
		const newest = last && (await heldItem(ctx, access, last, now));
		if (
			newest &&
			newest.version > item.version &&
			setsRight({ ...newest, told: isTold(newest) })
		) {
			corrected.add(newest.text);
		}
	}
	return [...corrected];
}

/**
 * A recitable session's words, as its episode holds them: its input, mirror
 * and distilled text, each already without what they asked to forget.
 */
const episodeWords = (parts: (string | undefined)[]) =>
	parts.filter((p): p is string => !!p?.trim()).join("\n\n");

/** `screenEpisodes` for `recall`: the recalled episodes a reader may see. */
export const screenCandidates = internalQuery({
	args: {
		keys: v.array(v.string()),
		now: queryNowArg,
		profileId: v.id("emotional_profiles"),
		replies: v.boolean(),
		/**
		 * Texts the episode lanes returned, handed back without what they
		 * asked to forget (#1081). Absent from a recall before it.
		 */
		texts: v.optional(v.array(v.object({ key: v.string(), text: v.string() }))),
		/** Keys whose words to return too: episodes only an item found. */
		withWords: v.optional(v.array(v.string())),
	},
	handler: async (ctx, { now, ...args }) =>
		await screenEpisodes(ctx, args, clientNow(now)),
	returns: v.array(episodeTraitsValidator),
});

/**
 * The keys of `screenEpisodes` alone.
 *
 * @deprecated Recall screens through `screenCandidates` since #1077, which
 * also returns what variety groups by. Kept for a recall action still running
 * across the deploy that replaced it.
 */
// DEPRECATED(remove-after: every deployment runs a post-#1077 backend): no caller left; use screenCandidates.
export const screenRecall = internalQuery({
	args: {
		keys: v.array(v.string()),
		profileId: v.id("emotional_profiles"),
		replies: v.boolean(),
	},
	handler: async (ctx, args) =>
		(await screenEpisodes(ctx, args, clientNow(undefined))).map((m) => m.key),
	returns: v.array(v.string()),
});

// =============================================================
// THE ADMIN READER (#1085): the one named exception to what a reader
// holds. Staff debugging a bad recall report see what memory keeps for one
// user, older versions and declined items included, each marked whether a
// reader holds it, and their follow-ups with the items each names and the
// outcome events it recorded (#1114). Never past `keptItem`: nothing
// forgotten (inside its undo window too), nothing resting on a crisis
// session, nothing with personal memory off. Only `admin/memoryView.ts`
// calls it, audited.
// =============================================================

/** Memory items the admin reader reads at most, newest versions first. */
const ADMIN_ITEMS = 500;

/** A memory item as the admin reader sees it. */
export interface AdminItem {
	inReach: boolean;
	item: Doc<"memory_items">;
}

/** A memory profile line whose evidence memory still keeps. */
interface AdminLine {
	line: Doc<"memory_profiles">["lines"][number];
	/**
	 * Every item it cites is in reach and citable: readers may see it,
	 * though the profile's token cap can still trim it.
	 */
	shown: boolean;
}

/**
 * One follow-up as the admin reader sees it (#1114): what it asked and how
 * they answered, beside the outcome event its answer recorded. Every item
 * it names is read as `keptItem` keeps it: null for one forgotten or purged
 * since, and then the anchor's questions, which name it, are left out.
 */
export interface AdminFollowUp {
	/** The anchored item, or null: none stored, or no longer kept. */
	anchorItem: AdminItem | null;
	card: Omit<
		Doc<"follow_up_cards">,
		"anchorQuestion" | "anchorQuestionAfter" | "cardText"
	>;
	/** Its answer's credit: at most one a card (`memory/tools.ts`). */
	outcomes: {
		event: Doc<"memory_outcome_events">;
		/** The tool credited, or null: forgotten or purged since. */
		tool: AdminItem | null;
		/** The guess a pick's credit replaced, or null. */
		replaced: AdminItem | null;
	}[];
	/** The tool picked under What helped?, the one undone, the one started. */
	picked: AdminItem | null;
	/** The anchor's questions, only while memory keeps its item. */
	questions: { after?: string; before: string } | null;
	started: AdminItem | null;
	undone: AdminItem | null;
}

/** What memory keeps for one user, as the admin reader sees it. */
export interface AdminMemory {
	/** Their follow-ups, newest first (`ADMIN_FOLLOW_UPS`). */
	followUps: AdminFollowUp[];
	/** They have more follow-ups than the admin reader reads. */
	followUpsCapped: boolean;
	items: AdminItem[];
	/** More items were kept than the admin reader reads (`ADMIN_ITEMS`). */
	itemsCapped: boolean;
	profile: { row: Doc<"memory_profiles">; lines: AdminLine[] } | null;
	/**
	 * Emotional signatures whose sessions are all in reach; `shown` as
	 * readers see them (Xolace Plus, among the newest they read).
	 */
	signatures: { signature: Doc<"signature_insights">; shown: boolean }[];
}

/**
 * Everything memory keeps for one user, for the admin memory view: every
 * kept item (`keptItem`) with whether readers hold it (`itemInReach`); the
 * memory profile's lines whose cited items are all kept, with whether
 * readers see each (`citable`); emotional signatures citing sessions in reach;
 * their follow-ups (`keptFollowUps`). Refuses any reader but `admin`.
 */
export async function adminMemory(
	ctx: QueryCtx,
	access: MemoryAccess
): Promise<AdminMemory> {
	if (access.reader !== "admin") {
		throw new Error(
			`adminMemory is for the admin reader only, not ${access.reader}`
		);
	}
	if (!access.personalMemory) {
		return {
			followUps: [],
			followUpsCapped: false,
			items: [],
			itemsCapped: false,
			profile: null,
			signatures: [],
		};
	}
	const now = Date.now();
	// The index is [profile, latest]: descending puts newest versions first.
	const rows = await ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_latest", (q) =>
			q.eq("emotionalProfileId", access.profileId)
		)
		.order("desc")
		.take(ADMIN_ITEMS);
	const items: AdminItem[] = [];
	for (const item of rows) {
		const kept = await keptItem(ctx, access, item);
		if (kept) {
			items.push({
				inReach: await itemInReach(ctx, access, item, now),
				item: kept,
			});
		}
	}
	const row = await memoryProfileRow(ctx, access.profileId);
	const followUps = await keptFollowUps(ctx, access, now);
	return {
		...followUps,
		items,
		itemsCapped: rows.length === ADMIN_ITEMS,
		profile: row && {
			lines: await keptLines(ctx, access, row, now),
			row,
		},
		signatures: await keptSignatures(ctx, access),
	};
}

/**
 * Emotional signatures citing sessions in reach, each shown to readers as
 * `signaturesInReach` shows it: Xolace Plus, among the newest it reads.
 */
async function keptSignatures(
	ctx: QueryCtx,
	access: MemoryAccess
): Promise<AdminMemory["signatures"]> {
	const profile = await ctx.db.get("emotional_profiles", access.profileId);
	const plus = profile !== null && (await hasPremium(ctx, profile));
	const rows = await signatureRows(ctx, access.profileId);
	const forgotten = await forgottenWords(ctx, access.profileId);
	const kept: AdminMemory["signatures"] = [];
	for (const [i, signature] of rows.entries()) {
		if (
			!saysForgotten(signature.text, forgotten) &&
			(await citesInReach(ctx, access, signature.citedSessionIds))
		) {
			kept.push({ shown: plus && i < SIGNATURE_INSIGHTS, signature });
		}
	}
	return kept;
}

/**
 * A memory profile's lines whose cited items memory still keeps, each with
 * whether readers see it: a line citing a forgotten, purged or crisis item
 * is left out, as `builtProfile` leaves it out.
 */
async function keptLines(
	ctx: QueryCtx,
	access: MemoryAccess,
	row: Doc<"memory_profiles">,
	now: number
): Promise<AdminLine[]> {
	// Each cited item judged once: kept at all, and citable by a reader.
	const judged = new Map<Id<"memory_items">, { citable: boolean } | null>();
	const judge = async (id: Id<"memory_items">) => {
		if (!judged.has(id)) {
			const item = await ctx.db.get("memory_items", id);
			judged.set(
				id,
				item && (await keptItem(ctx, access, item))
					? { citable: (await citable(ctx, access, item, now)) !== null }
					: null
			);
		}
		return judged.get(id) ?? null;
	};
	const lines: AdminLine[] = [];
	for (const line of row.lines) {
		const evidence: ({ citable: boolean } | null)[] = [];
		for (const id of line.itemIds) {
			evidence.push(await judge(id));
		}
		if (evidence.length > 0 && evidence.every((e) => e !== null)) {
			lines.push({ line, shown: evidence.every((e) => e?.citable) });
		}
	}
	return lines;
}

/** Follow-ups the admin reader shows at most, newest first. */
const ADMIN_FOLLOW_UPS = 50;
/**
 * Cards it looks through at most for them: hidden ones (acute, a crisis)
 * are skipped, so it reads past the 50 it shows, but not without end.
 */
const ADMIN_FOLLOW_UPS_READ = 4 * ADMIN_FOLLOW_UPS;
/** A card records one outcome event; more is a stray, still shown. */
const OUTCOMES_PER_CARD = 5;

/**
 * Their follow-ups for the admin memory view (#1114), newest first, each
 * with the items it names as memory keeps them and the outcome events its
 * answer recorded. Never an acute follow-up, nor one about a session memory
 * may not recite or no longer theirs and kept: nothing resting on one shows.
 * Not `cardText`, which is written from the session's mirror, and an
 * anchor's questions and day only while its item is kept.
 */
async function keptFollowUps(
	ctx: QueryCtx,
	access: MemoryAccess,
	now: number
): Promise<Pick<AdminMemory, "followUps" | "followUpsCapped">> {
	const cards = await ctx.db
		.query("follow_up_cards")
		.withIndex("by_profile_created", (q) =>
			q.eq("emotionalProfileId", access.profileId)
		)
		.order("desc")
		// One past what it looks through says whether any went unread.
		.take(ADMIN_FOLLOW_UPS_READ + 1);
	// Each item named judged once: kept at all, and held by a reader.
	const judged = new Map<Id<"memory_items">, AdminItem | null>();
	const judge = async (id: Id<"memory_items"> | undefined) => {
		if (id === undefined) {
			return null;
		}
		if (!judged.has(id)) {
			const item = await ctx.db.get("memory_items", id);
			const kept = item && (await keptItem(ctx, access, item));
			judged.set(
				id,
				kept && item
					? { inReach: await itemInReach(ctx, access, item, now), item: kept }
					: null
			);
		}
		return judged.get(id) ?? null;
	};
	const followUps: AdminFollowUp[] = [];
	// Capped once a card that would show is left out, or cards went unread.
	let capped = cards.length > ADMIN_FOLLOW_UPS_READ;
	for (const card of cards.slice(0, ADMIN_FOLLOW_UPS_READ)) {
		if (await restsOnUnkept(ctx, access, card)) {
			continue;
		}
		if (followUps.length === ADMIN_FOLLOW_UPS) {
			capped = true;
			break;
		}
		const {
			anchorDate,
			anchorQuestion,
			anchorQuestionAfter,
			cardText,
			...rest
		} = card;
		const anchorItem = await judge(card.anchorItemId);
		// A forgotten event's day is its detail too: shown only while kept.
		const shown = {
			...rest,
			...(anchorItem && anchorDate !== undefined ? { anchorDate } : {}),
		};
		const events = await ctx.db
			.query("memory_outcome_events")
			.withIndex("by_cardId", (q) => q.eq("cardId", card._id))
			.take(OUTCOMES_PER_CARD);
		const outcomes: AdminFollowUp["outcomes"] = [];
		for (const event of events) {
			outcomes.push({
				event,
				replaced: await judge(event.replaced?.itemId),
				tool: await judge(event.itemId),
			});
		}
		followUps.push({
			anchorItem,
			card: shown,
			outcomes,
			picked: await judge(card.helpedPick?.itemId),
			questions:
				anchorItem && anchorQuestion !== undefined
					? {
							before: anchorQuestion,
							...(anchorQuestionAfter !== undefined && {
								after: anchorQuestionAfter,
							}),
						}
					: null,
			started: await judge(card.toolStarted?.itemId),
			undone: await judge(card.helpedPickUndone?.itemId),
		});
	}
	return {
		followUps,
		followUpsCapped: capped,
	};
}

/**
 * Whether a follow-up rests on what memory never keeps: an acute card, or
 * a session gone, no longer theirs or not kept, or one memory may not
 * recite (`recitable`: a crisis, a Talk whose words stay private, or from
 * before memory was last turned on).
 */
async function restsOnUnkept(
	ctx: QueryCtx,
	access: Pick<MemoryAccess, "personalMemory" | "profileId" | "since">,
	card: Doc<"follow_up_cards">
): Promise<boolean> {
	if (card.tier === "acute") {
		return true;
	}
	const session = await ctx.db.get("sessions", card.sessionId);
	return !(
		session &&
		session.emotionalProfileId === access.profileId &&
		session.kept !== false &&
		recitable(access, session)
	);
}
