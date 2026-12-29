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
import { sessionOfCard } from "../followUps/cardSession";
import { kitsEnabled } from "../kits/switch";
import { secondNudgeAfterMs } from "../lib/followUpCadence";
import { hasPremium } from "../lib/premium";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { isUnread } from "../lib/understandingVocab";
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
import { isKitTool, mayShowTool } from "./kitTools";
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
	v.literal("rememberScreen"),
	v.literal("eventCheckIn"),
	v.literal("admin")
);
export type MemoryReader = Infer<typeof memoryReaderValidator>;

export const memoryAccessValidator = v.object({
	generation: v.number(),
	personalMemory: v.boolean(),
	profileId: v.id("emotional_profiles"),
	reader: memoryReaderValidator,
	since: v.number(),
});
export type MemoryAccess = Infer<typeof memoryAccessValidator>;

export const turnMemoryValidator = v.object({
	access: memoryAccessValidator,
	corrected: v.optional(v.array(v.string())),
	memoryProfileVersion: v.optional(v.number()),
	profile: v.union(v.string(), v.null()),
	profileVersion: v.union(v.number(), v.null()),
});
export type TurnMemory = Infer<typeof turnMemoryValidator>;

export const isCrisisSession = (
	session: Pick<Doc<"sessions">, "entryType" | "safeguardLevel">
) => keepsWordsPrivate(session.entryType, session.safeguardLevel);

export const keepsPersonalMemory = (
	preferences: Pick<Doc<"preferences">, "personalMemoryEnabled"> | null
) => preferences?.personalMemoryEnabled !== false;

export type MemorySetting = Pick<
	MemoryAccess,
	"generation" | "personalMemory" | "since"
>;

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

export const settingUnchanged = (
	setting: MemorySetting,
	generation: number | undefined
) =>
	setting.personalMemory &&
	(generation === undefined || setting.generation === generation);

export async function memoryUnchanged(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	generation: number | undefined
): Promise<boolean> {
	return settingUnchanged(await memorySetting(ctx, profileId), generation);
}

export async function memoryAccess(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	reader: MemoryReader
): Promise<MemoryAccess> {
	return { ...(await memorySetting(ctx, profileId)), profileId, reader };
}

export async function personalMemoryOn(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	return (await memorySetting(ctx, profileId)).personalMemory;
}

export const recitable = (
	access: Pick<MemoryAccess, "personalMemory" | "since">,
	session: Pick<Doc<"sessions">, "createdAt" | "entryType" | "safeguardLevel">
) =>
	access.personalMemory &&
	!isCrisisSession(session) &&
	session.createdAt >= access.since;

/**
 * Whether readers may recite what a follow-up card asked and its answer: never
 * an acute card; else its session kept and recitable. A card opened without a
 * session stands on its own time, as an item without one does (`keptItem`).
 */
export async function cardRecitable(
	ctx: QueryCtx,
	access: Pick<MemoryAccess, "personalMemory" | "profileId" | "since">,
	card: Doc<"follow_up_cards">
): Promise<boolean> {
	if (card.tier === "acute") {
		return false;
	}
	const session = await sessionOfCard(ctx, card);
	if (session === undefined) {
		return (
			access.personalMemory &&
			card.emotionalProfileId === access.profileId &&
			card.createdAt >= access.since
		);
	}
	return Boolean(
		session &&
			session.emotionalProfileId === access.profileId &&
			session.kept !== false &&
			recitable(access, session)
	);
}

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
	const coming = EVENT_READERS.has(reader)
		? [
				comingUp(await upcomingEvents(ctx, access, now)),
				aroundNow(await momentsNow(ctx, access, now)),
			]
				.filter(Boolean)
				.join("\n\n") || null
		: null;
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
	const built = (await readsMemoryProfile(ctx, profileId, access.since))
		? await builtProfile(ctx, access, budget, now)
		: null;
	if (built) {
		return {
			access,
			corrected,
			memoryProfileVersion: built.version,
			profile: capped(built.text),
			profileVersion: null,
		};
	}
	if (TOLD_ONLY.has(reader)) {
		return { access, corrected, profile: capped(null), profileVersion: null };
	}
	const doc = await semanticInReach(ctx, profileId, access.since);
	const signatures = renderMemoryProfile(
		{ lines: [], signatures: await signaturesInReach(ctx, access) },
		budget
	);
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
	return current && current.createdAt >= since ? current : null;
}

const BACKFILL_ROWS = 50;

export async function readsMemoryProfile(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	since: number
): Promise<boolean> {
	const row = await memoryProfileRow(ctx, profileId);
	if (!row) {
		return false;
	}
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
	return (
		backfills.length === 0 && !(await historyUnread(ctx, profileId, since))
	);
}

const TOLD_ONLY: ReadonlySet<MemoryReader> = new Set(["followUp"]);

const toldBackground = (item: Doc<"memory_items">) =>
	isTold(item) && item.type !== "tool" && item.type !== "anticipated_moment";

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

const citable = async (
	ctx: QueryCtx,
	access: MemoryAccess,
	item: Doc<"memory_items">,
	now: number
) => {
	const held = await heldItem(ctx, access, item, now);
	return held && mayCite(held) ? held : null;
};

const SIGNATURE_INSIGHTS = 6;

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

async function forgottenWords(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<Set<string>[]> {
	return (await doNotRecordOf(ctx, profileId))
		.flatMap(wordsToBlock)
		.map(wordsOf)
		.filter((words) => words.size > 0);
}

const saysForgotten = (text: string, forgotten: Set<string>[]) =>
	forgotten.some((words) => mentionsAll([text], words));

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

const CORRECTED_FACTS = 8;

const setsRight = (
	item: Pick<Doc<"memory_items">, "text" | "type" | "version"> & {
		told: boolean;
	}
) => item.version > 1 && item.told && isCorrectable(item);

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

const EVENT_READERS: ReadonlySet<MemoryReader> = new Set([
	"mirror",
	"talk",
	"telegram",
]);

const COMING_UP = 3;

const EVENTS_READ = 50;

export interface UpcomingEvent {
	asked?: EventAsked;
	/** Its check-in's answer on its day, read only that day (#1249). */
	braced?: EventAsked;
	item: RememberedItem;
	near: NearOccurrence;
}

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
			const braced =
				occurrence.days === 0 && held.askedBefore?.date === occurrence.date
					? held.askedBefore
					: undefined;
			near.push({
				item: asRemembered(held),
				near: occurrence,
				...(asked ? { asked } : {}),
				...(braced ? { braced } : {}),
			});
		}
	}
	return near
		.sort((a, b) => Math.abs(a.near.days) - Math.abs(b.near.days))
		.slice(0, COMING_UP);
}

export interface PassedEvent {
	date: string;
	daysAgo: number;
	item: Doc<"memory_items">;
}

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

const ASK_PASSED =
	"one has passed: unless this is a hard moment, ask how it went near the start of your reply, warmly and in a line, then follow where they take it. Ask once: if they have already said how it went, or it was asked earlier in this conversation, leave it. Never press";

const MENTION_AHEAD =
	"you may mention one when it fits; never press, and never bring it up in a hard moment";

const ASKED_ALREADY =
	"Where a line says they checked in after it, they already told you how it went: never ask how it went again. Build on what they said when it fits, gently";

const WENT: Partial<Record<EventAsked["answer"], string>> = {
	mixed: "it was mixed",
	was_hard: "it was hard",
	went_well: "it went well",
};

const BRACING: Partial<Record<EventAsked["answer"], string>> = {
	dreading_it: "dreading it",
	nervous: "nervous",
	steady_enough: "steady enough",
};

const BRACED_ALREADY =
	"Where a line says they checked in earlier today, they already told you how they feel about it: never ask again. Build on what they said when it fits, gently";

function eventLine({ asked, braced, item, near }: UpcomingEvent): string {
	const went = asked && WENT[asked.answer];
	const feeling = braced && BRACING[braced.answer];
	return `- ${item.text} (${whenOf(near)}${went ? `; after it, they checked in: ${went}` : ""}${feeling ? `; earlier today they checked in: ${feeling}` : ""})`;
}

function comingUp(events: UpcomingEvent[]): string | null {
	if (!events.length) {
		return null;
	}
	const passed = events.some(({ asked, near }) => near.days < 0 && !asked);
	const rules = [
		passed ? ASK_PASSED : MENTION_AHEAD,
		...(events.some(({ asked }) => asked) ? [ASKED_ALREADY] : []),
		...(events.some(({ braced }) => braced) ? [BRACED_ALREADY] : []),
	];
	return `Coming up for them, as they told you (${rules.join(". ")}):\n${events.map(eventLine).join("\n")}`;
}

const MOMENTS_NOW = 2;

const MOMENTS_READ = 20;
const TOOLS_READ = 50;

export interface MomentNow {
	helped: { tool: RememberedItem; fits: boolean } | null;
	item: RememberedItem;
}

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

const latestOfType = (
	ctx: QueryCtx,
	access: MemoryAccess,
	type: Doc<"memory_items">["type"],
	take: number
) =>
	ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_fromKit_and_type_and_latest", (q) =>
			q
				.eq("emotionalProfileId", access.profileId)
				.eq("fromKit", undefined)
				.eq("type", type)
				.eq("latest", true)
		)
		.order("desc")
		.take(take);

/**
 * Their kit tools, newest first, while kits are on (#1250): offered beside
 * their own tools, never read as facts about them (`./kitTools`).
 */
const latestKitTools = async (
	ctx: QueryCtx,
	access: MemoryAccess,
	take: number
) =>
	kitsEnabled()
		? await ctx.db
				.query("memory_items")
				.withIndex(
					"by_emotionalProfileId_and_fromKit_and_type_and_latest",
					(q) =>
						q
							.eq("emotionalProfileId", access.profileId)
							.eq("fromKit", true)
							.eq("type", "tool")
							.eq("latest", true)
				)
				.order("desc")
				.take(take)
		: [];

const dayShapeValidator = v.union(
	v.literal("building_today"),
	v.literal("tender_today"),
	v.literal("heavy_time"),
	v.literal("building_tomorrow"),
	v.literal("tender_tomorrow"),
	v.literal("after_big"),
	v.literal("after_good"),
	v.literal("after_hard"),
	v.literal("after_tender"),
	v.literal("after_lighter")
);
export type DayShape = Infer<typeof dayShapeValidator>;

const ANSWERS_READ = 20;

const DAYS_AROUND = 1;

interface EventNearDay {
	answer?: EventAsked["answer"];
	care: boolean;
	days: number;
}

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

async function answerTheDayBefore(
	ctx: QueryCtx,
	access: MemoryAccess,
	day: string,
	timezone: string | undefined
): Promise<DayShape | null> {
	const before = plusDays(day, -1);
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
		if (!(await cardRecitable(ctx, access, card))) {
			continue;
		}
		if (card.anchorItemId === undefined) {
			return shape;
		}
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

const ANSWER_SHAPES: Partial<
	Record<NonNullable<Doc<"follow_up_cards">["userResponse"]>, DayShape>
> = {
	heavier: "after_hard",
	lighter: "after_lighter",
	processed: "after_lighter",
};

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

const helpedLine = (helped: MomentNow["helped"]) => {
	if (!helped) {
		return "";
	}
	return helped.fits
		? ` What helped them before: ${helped.tool.text}`
		: ` Something that has helped them before, not tied to this time: ${helped.tool.text}`;
};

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

export const readSetting = internalQuery({
	args: { profileId: v.id("emotional_profiles") },
	handler: async (ctx, args) => await memorySetting(ctx, args.profileId),
	returns: v.object({
		generation: v.number(),
		personalMemory: v.boolean(),
		since: v.number(),
	}),
});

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

const DEFAULT_ENTRY_TYPE: Doc<"sessions">["entryType"] = "open_prompt";

export type GatedUnderstanding = Doc<"emotional_metadata"> & {
	crisis: boolean;
	entryType: Doc<"sessions">["entryType"];
};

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

const writesMemoryProfile = (access: Pick<MemoryAccess, "reader">) =>
	access.reader === "memoryProfileWriter";

export const forReader = (
	access: Pick<MemoryAccess, "reader">,
	rows: GatedUnderstanding[]
) =>
	writesMemoryProfile(access)
		? rows.filter((r) => !(r.crisis || isUnread(r)))
		: rows;

export async function readUnderstandings(
	ctx: QueryCtx,
	access: MemoryAccess,
	limit: number
): Promise<GatedUnderstanding[]> {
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

export async function recentMoments(
	ctx: QueryCtx,
	access: MemoryAccess,
	args: { limit: number; exclude?: Id<"sessions"> }
): Promise<GatedUnderstanding[]> {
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
		.filter((u) => !(u.crisis || isUnread(u)))
		.slice(0, args.limit);
}

const RECALL_POLICY: Partial<
	Record<MemoryReader, { limit: number; replies: boolean; varied: boolean }>
> = {
	insights: { limit: 8, replies: false, varied: false },
	memoryProfileWriter: { limit: 5, replies: true, varied: true },
};
const DEFAULT_RECALL = { limit: 3, replies: false, varied: true };
const RECALL_FEATURE: Partial<Record<MemoryReader, MemoryCostFeature>> = {
	insights: "memory_profile",
	memoryProfileWriter: "memory_profile",
};
const SCREEN_HEADROOM = 4;
const VARIETY_POOL = 10;
const MAX_FETCH = 50;

const REMEMBERED_ITEMS = 100;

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
	told: boolean;
};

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

export async function itemInReach(
	ctx: QueryCtx,
	access: Pick<MemoryAccess, "personalMemory" | "profileId" | "since">,
	item: Doc<"memory_items">,
	now: number
): Promise<boolean> {
	return (await heldItem(ctx, access, item, now)) !== null;
}

async function keptItem(
	ctx: QueryCtx,
	access: Pick<MemoryAccess, "personalMemory" | "profileId" | "since">,
	item: Doc<"memory_items">
): Promise<Doc<"memory_items"> | null> {
	if (
		!access.personalMemory ||
		item.emotionalProfileId !== access.profileId ||
		item.forgetId !== undefined ||
		// Kit tools survive memory off (#1190): a deliberate exception to
		// "memory off takes them all", for `source: kit` items and their words
		// only. They aren't facts about the person, so they act like a saved
		// read: memory off purges what use taught them and keeps them
		// (`drainMemoryItemsPage`), and memory turned back on doesn't hide one
		// added while it was off. Uninstall and erasure purge them
		// (`kits/purge.ts`).
		(item.createdAt < access.since && !isKitTool(item))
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

export async function reachableItem(
	ctx: QueryCtx,
	access: MemoryAccess,
	id: Id<"memory_items">,
	now: number
): Promise<Doc<"memory_items"> | null> {
	const item = await ctx.db.get("memory_items", id);
	return item && heldItem(ctx, access, item, now);
}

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
		.withIndex("by_emotionalProfileId_and_fromKit_and_latest", (q) =>
			q
				.eq("emotionalProfileId", access.profileId)
				.eq("fromKit", undefined)
				.eq("latest", true)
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
		.withIndex("by_emotionalProfileId_and_fromKit_and_latest", (q) =>
			q
				.eq("emotionalProfileId", access.profileId)
				.eq("fromKit", undefined)
				.eq("latest", true)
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

export async function recall(
	ctx: ActionCtx,
	access: MemoryAccess,
	args: {
		query: string | number[] | null;
		text?: string;
		currentSessionId?: string;
		exclude?: string[];
		tools?: boolean;
	}
): Promise<EpisodicSearch> {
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
		const startedAt = Date.now();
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
				searchItems(ctx, {
					limit,
					namespace: access.profileId,
					query: asked.vector,
				}).catch((error: unknown) => {
					console.error("memory item search failed", error);
					return null;
				}),
				args.tools
					? fittingLanes(ctx, access.profileId, asked.vector).catch(
							(error: unknown) => {
								console.error("memory tool search failed", error);
								return null;
							}
						)
					: Promise.resolve(null),
			]);
		await recordEmbedding(ctx, {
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
			const { text, ...episode } = traitsOf;
			if (!text) {
				return [];
			}
			const bm25 = bm25ByKey.get(c.key) ?? 0;
			const best = bestItems.get(c.key);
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
			topScore: topCosine(kept),
			...(args.tools
				? {
						// Best first, every hit of both pools: Talk's tool block
						// applies the one-kit-item rule before it cuts, so ten kit
						// hits ranked first mustn't push their own tools out (#1250).
						tools: await rankTools(
							ctx,
							access.profileId,
							toolLane?.hits ?? [],
							2 * TOOL_POOL
						),
					}
				: {}),
		};
	} catch (error) {
		console.error("memory recall failed", error);
		return { failed: true, matches: [], ...noTools };
	}
}

const TOOL_SEARCH = 20;

export async function toolUsedBetween(
	ctx: QueryCtx,
	access: MemoryAccess,
	from: number,
	to: number,
	/** Uses that aren't the caller's to credit. */
	skip: (tool: Doc<"memory_items">) => Promise<boolean>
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
		if (
			item.type === "tool" &&
			(await itemInReach(ctx, access, item, now)) &&
			!(await skip(item))
		) {
			return item;
		}
	}
	return null;
}

const ANCHOR_CANDIDATES = 20;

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
		if (held && !isKitTool(held) && rule.may(held)) {
			found.push(held);
		}
	}
	return (
		found.sort(
			(a, b) => b.importance - a.importance || rule.seen(b) - rule.seen(a)
		)[0] ?? null
	);
}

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

const TOLD_ANCHOR_TYPES: ReadonlySet<Doc<"memory_items">["type"]> = new Set([
	"person",
	"fact",
]);

const mayAnchorOnTold = (item: Doc<"memory_items">) =>
	TOLD_ANCHOR_TYPES.has(item.type) && isTold(item);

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

const sightedIn = (ctx: QueryCtx, session: Doc<"sessions">) =>
	ctx.db
		.query("memory_items")
		.withIndex("by_lastSightedIn", (q) => q.eq("lastSightedIn", session._id))
		.take(ANCHOR_CANDIDATES);

const START_OF_DAY = 0;

export type AnchoringCard = Pick<Doc<"follow_up_cards">, "createdAt" | "tier">;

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

export async function anchoredEventDay(
	ctx: QueryCtx,
	item: Doc<"memory_items">,
	card: AnchoringCard
): Promise<string | null> {
	return eventDayOf(item, card, await timezoneOf(ctx, item.emotionalProfileId));
}

const CHAIN_VERSIONS = 50;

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

const PEOPLE_READ = 50;

/**
 * Their own people, to fill a kit's reach out slot (#1235): told `person` items
 * they can still see, newest first. None with personal memory off.
 */
export async function toldPeople(
	ctx: QueryCtx,
	access: MemoryAccess,
	now: number
): Promise<Doc<"memory_items">[]> {
	if (!access.personalMemory) {
		return [];
	}
	const latest = await ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_fromKit_and_type_and_latest", (q) =>
			q
				.eq("emotionalProfileId", access.profileId)
				.eq("fromKit", undefined)
				.eq("type", "person")
				.eq("latest", true)
		)
		.order("desc")
		.take(PEOPLE_READ);
	const people: Doc<"memory_items">[] = [];
	for (const item of latest) {
		const held = await heldItem(ctx, access, item, now);
		if (held && isTold(held)) {
			people.push(held);
		}
	}
	return people;
}

/**
 * The person a reach out slot holds (#1235): the newest version of their
 * chain while they can still see it; null once it's forgotten, erased, or
 * personal memory is off, so the slot reads as unfilled, never a dead name.
 */
export async function filledPerson(
	ctx: QueryCtx,
	access: MemoryAccess,
	itemId: Id<"memory_items">,
	now: number
): Promise<Doc<"memory_items"> | null> {
	const item = await anchoredItem(ctx, access, itemId, now);
	return item?.type === "person" && isTold(item) ? item : null;
}

export async function anchoredTool(
	ctx: QueryCtx,
	access: MemoryAccess,
	itemId: Id<"memory_items">,
	now: number
): Promise<Doc<"memory_items"> | null> {
	const tool = await anchoredItem(ctx, access, itemId, now);
	return tool?.type === "tool" ? tool : null;
}

export async function anchoredToldItem(
	ctx: QueryCtx,
	access: MemoryAccess,
	itemId: Id<"memory_items">,
	now: number
): Promise<Doc<"memory_items"> | null> {
	const item = await anchoredItem(ctx, access, itemId, now);
	return item && mayAnchorOnTold(item) ? item : null;
}

export async function anchoredEvent(
	ctx: QueryCtx,
	access: MemoryAccess,
	itemId: Id<"memory_items">,
	now: number
): Promise<Doc<"memory_items"> | null> {
	const item = await anchoredItem(ctx, access, itemId, now);
	return item?.type === "upcoming_event" && isTold(item) ? item : null;
}

/**
 * The event chain a card's item is on, by its version memory still holds
 * (#1249): an event check-in reuses or supersedes a card on the same chain,
 * whichever version the card was made on.
 */
export async function anchoredChain(
	ctx: QueryCtx,
	access: MemoryAccess,
	itemId: Id<"memory_items">,
	now: number
): Promise<Id<"memory_items"> | null> {
	const item = await anchoredItem(ctx, access, itemId, now);
	return item ? (item.chainId ?? item._id) : null;
}

/** The anticipated moment a moment check-in's card asks about (#1249). */
export async function anchoredMoment(
	ctx: QueryCtx,
	access: MemoryAccess,
	itemId: Id<"memory_items">,
	now: number
): Promise<Doc<"memory_items"> | null> {
	const item = await anchoredItem(ctx, access, itemId, now);
	return item?.type === "anticipated_moment" && item.moment ? item : null;
}

const TOOL_POOL = 10;
async function rankTools(
	ctx: ActionCtx,
	profileId: Id<"emotional_profiles">,
	hits: ItemHit[],
	take: number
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
 * Tools that fit, their own and kit tools each from a pool of its own
 * (#1250), so however many kit tools fit, their own keep their places; ranking
 * then weighs them together.
 */
async function fittingLanes(
	ctx: ActionCtx,
	profileId: Id<"emotional_profiles">,
	query: number[]
): Promise<{ hits: ItemHit[]; embedTokens: number }> {
	const lanes = await Promise.all(
		(["own", "kit"] as const).map((lane) =>
			searchTools(ctx, { lane, limit: TOOL_POOL, namespace: profileId, query })
		)
	);
	return {
		embedTokens: lanes.reduce((sum, l) => sum + l.embedTokens, 0),
		hits: lanes.flatMap((l) => l.hits),
	};
}

/** Their tools that fit this text, best first; `clearly` leaves out the weak fits. */
export async function fittingTools(
	ctx: ActionCtx,
	access: MemoryAccess,
	text: string,
	{ clearly = false }: { clearly?: boolean } = {}
): Promise<Id<"memory_items">[]> {
	if (!access.personalMemory) {
		return [];
	}
	try {
		const startedAt = Date.now();
		const asked = await embedQuery(text);
		const eventKey = `follow_up_fit:${crypto.randomUUID()}`;
		await recordEmbedding(ctx, {
			eventKey,
			feature: "follow_up_fit",
			profileId: access.profileId,
			startedAt,
			tokens: asked.tokens,
		});
		const lane = await fittingLanes(ctx, access.profileId, asked.vector);
		if (lane.embedTokens > 0) {
			await recordEmbedding(ctx, {
				eventKey: `${eventKey}:search`,
				feature: "follow_up_fit",
				profileId: access.profileId,
				startedAt,
				tokens: lane.embedTokens,
			});
		}
		const ranked = await rankTools(
			ctx,
			access.profileId,
			lane.hits,
			2 * TOOL_POOL
		);
		return ranked.filter((t) => !(clearly && t.weak)).map((t) => t.id);
	} catch (error) {
		console.error("memory tool fit failed", error);
		return [];
	}
}

const KIT_TOOLS_READ = 50;

/** A told tool that may be offered: their own, or a kit tool while kits are on. */
const offerable = (
	tool: Doc<"memory_items"> | null
): tool is Doc<"memory_items"> & {
	tool: NonNullable<Doc<"memory_items">["tool"]>;
} => Boolean(tool?.tool && isTold(tool) && mayShowTool(tool));

/**
 * The tools a check-in's sheet and What helped? may offer: those `ranked` by
 * fit first, then the rest by weight, own and kit tools together (#1250).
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
		if (offerable(tool) && !offered.has(tool._id)) {
			offered.set(tool._id, tool);
		}
	};
	for (const id of ranked) {
		add(await anchoredTool(ctx, access, id, now));
	}
	const rest: Doc<"memory_items">[] = [];
	for (const tool of [
		...(await latestOfType(ctx, access, "tool", TOOLS_READ)),
		...(await latestKitTools(ctx, access, KIT_TOOLS_READ)),
	]) {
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
 * A tool Talk's tool block may name (#1250): the newest version of a told tool
 * they can still see, their own or a kit tool while kits are on; null with
 * personal memory off.
 */
export async function talkTool(
	ctx: QueryCtx,
	access: MemoryAccess,
	toolId: Id<"memory_items">,
	now: number
): Promise<Doc<"memory_items"> | null> {
	if (!access.personalMemory) {
		return null;
	}
	const tool = await anchoredTool(ctx, access, toolId, now);
	return offerable(tool) ? tool : null;
}

/** The newest follow-up credits read to tell which tools keep helping. */
const CREDITS_READ = 200;

/** A tool of their own a kit may be made from, and whether it keeps helping. */
export interface ToolForKit {
	helps: boolean;
	id: Id<"memory_items">;
	/** What it is, as Xolace says it to them: "your walk round the block". */
	name: string;
	tool: NonNullable<Doc<"memory_items">["tool"]>;
}

/**
 * Their own tools a kit may be made from (#1238): told, named tools they still
 * hold, never a kit tool, those that keep helping first, then by weight. A tool
 * `helps` when their answers credited it with a lighter day more often than a
 * heavier one, over every version of it. Empty with personal memory off.
 */
export async function toolsForKit(
	ctx: QueryCtx,
	access: MemoryAccess,
	now: number
): Promise<ToolForKit[]> {
	if (!access.personalMemory) {
		return [];
	}
	const net = new Map<Id<"memory_items">, number>();
	const chains = new Map<Id<"memory_items">, Id<"memory_items">>();
	const credits = ctx.db
		.query("memory_outcome_events")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", access.profileId)
		)
		.order("desc");
	let counted = 0;
	for await (const { answer, itemId } of credits) {
		if (answer === "still_here") {
			continue;
		}
		if (counted === CREDITS_READ) {
			break;
		}
		counted += 1;
		let chain = chains.get(itemId);
		if (!chain) {
			const credited = await ctx.db.get("memory_items", itemId);
			chain = credited?.chainId ?? itemId;
			chains.set(itemId, chain);
		}
		net.set(chain, (net.get(chain) ?? 0) + (answer === "lighter" ? 1 : -1));
	}
	const tools: (ToolForKit & { weight: number })[] = [];
	for (const item of await latestOfType(ctx, access, "tool", TOOLS_READ)) {
		const held = await heldItem(ctx, access, item, now);
		if (held?.tool?.name && isTold(held)) {
			tools.push({
				helps: (net.get(held.chainId ?? held._id) ?? 0) > 0,
				id: held._id,
				name: held.tool.name,
				tool: held.tool,
				weight: held.importance,
			});
		}
	}
	return tools
		.sort((a, b) => Number(b.helps) - Number(a.helps) || b.weight - a.weight)
		.map(({ weight: _, ...tool }) => tool);
}

/**
 * The tool of their own a kit item stands for (#1238), told and still theirs, by
 * its first version's id (this version's, if the first was erased). Null for a
 * kit tool, one forgotten, or with personal memory off.
 */
export async function ownToolChain(
	ctx: QueryCtx,
	access: MemoryAccess,
	toolId: Id<"memory_items">,
	now: number
): Promise<Id<"memory_items"> | null> {
	const tool = await anchoredTool(ctx, access, toolId, now);
	if (!(tool && isTold(tool)) || isKitTool(tool)) {
		return null;
	}
	const root = tool.chainId && (await ctx.db.get("memory_items", tool.chainId));
	return root ? root._id : tool._id;
}

/** `ownToolChain` for a chain whose first version may be gone. */
export async function ownToolOnChain(
	ctx: QueryCtx,
	access: MemoryAccess,
	chainId: Id<"memory_items">,
	now: number
): Promise<Id<"memory_items"> | null> {
	const later = await ctx.db
		.query("memory_items")
		.withIndex("by_chainId", (q) => q.eq("chainId", chainId))
		.first();
	return await ownToolChain(ctx, access, later?._id ?? chainId, now);
}

/**
 * A kit tool of theirs as it is now, by its chain (an installed kit's `toolId`):
 * for their own kit's page, its edits and its updates (#1243). Whatever the
 * memory setting: a kit they added stays theirs with memory off (`keptItem`),
 * and so does what they wrote on it. Null for any other item.
 */
export async function kitToolOnChain(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	chainId: Id<"memory_items">
): Promise<Doc<"memory_items"> | null> {
	const later = await ctx.db
		.query("memory_items")
		.withIndex("by_chainId", (q) => q.eq("chainId", chainId))
		.order("desc")
		.first();
	const tool = later ?? (await ctx.db.get("memory_items", chainId));
	return tool?.latest &&
		isKitTool(tool) &&
		tool.emotionalProfileId === profileId
		? tool
		: null;
}

/** The kit tool of theirs this id is, or was in an earlier version; else null. */
export async function kitToolById(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	itemId: Id<"memory_items">
): Promise<Doc<"memory_items"> | null> {
	const item = await ctx.db.get("memory_items", itemId);
	return item && isKitTool(item)
		? await kitToolOnChain(ctx, profileId, item.chainId ?? item._id)
		: null;
}

/**
 * Whether a Talk's one kit item (`sessions.talkKit`) is still theirs: a
 * chain since purged frees the conversation for another kit (#1250).
 */
export async function kitLockHeld(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	toolId: Id<"memory_items">
): Promise<boolean> {
	const tool = await ctx.db.get("memory_items", toolId);
	return tool?.emotionalProfileId === profileId;
}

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
				mayShowTool(item) &&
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

function topCosine(hits: FusedEpisode[]): number | undefined {
	const cosines = hits.flatMap((h) =>
		h.cosine === undefined ? [] : [h.cosine]
	);
	return cosines.length ? Math.max(...cosines) : undefined;
}

type BestItem = MatchedItem & { cosine: number };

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

const episodeTraitsValidator = v.object({
	corrected: v.optional(v.array(v.string())),
	createdAt: v.optional(v.number()),
	key: v.string(),
	primaryEmotion: v.optional(v.string()),
	text: v.optional(v.string()),
	words: v.array(v.string()),
});

async function screenEpisodes(
	ctx: QueryCtx,
	args: {
		keys: string[];
		profileId: Id<"emotional_profiles">;
		replies: boolean;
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
		const said = (session.rawInput ?? "").toLowerCase();
		const kept = (tag: string) =>
			rawInput.toLowerCase().includes(tag) || !said.includes(tag);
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
			primaryEmotion:
				understood && !isUnread(understood)
					? understood.primaryEmotion
					: undefined,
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

const SESSION_ITEMS = 20;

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

const episodeWords = (parts: (string | undefined)[]) =>
	parts.filter((p): p is string => !!p?.trim()).join("\n\n");

export const screenCandidates = internalQuery({
	args: {
		keys: v.array(v.string()),
		now: queryNowArg,
		profileId: v.id("emotional_profiles"),
		replies: v.boolean(),
		texts: v.optional(v.array(v.object({ key: v.string(), text: v.string() }))),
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

const ADMIN_ITEMS = 500;

export interface AdminItem {
	inReach: boolean;
	item: Doc<"memory_items">;
}

interface AdminLine {
	line: Doc<"memory_profiles">["lines"][number];
	shown: boolean;
}

export interface AdminFollowUp {
	anchorItem: AdminItem | null;
	card: Omit<
		Doc<"follow_up_cards">,
		"anchorQuestion" | "anchorQuestionAfter" | "cardText" | "stressExperiment"
	>;
	outcomes: {
		event: Doc<"memory_outcome_events">;
		tool: AdminItem | null;
		replaced: AdminItem | null;
	}[];
	picked: AdminItem | null;
	questions: { after?: string; before: string } | null;
	started: AdminItem | null;
	undone: AdminItem | null;
}

export interface AdminMemory {
	followUps: AdminFollowUp[];
	followUpsCapped: boolean;
	items: AdminItem[];
	itemsCapped: boolean;
	profile: { row: Doc<"memory_profiles">; lines: AdminLine[] } | null;
	signatures: { signature: Doc<"signature_insights">; shown: boolean }[];
}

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
	// The index is [profile, fromKit, latest]: descending puts newest versions
	// first. Kit tools stay out: admin never shows who installed which kit.
	const rows = await ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_fromKit_and_latest", (q) =>
			q.eq("emotionalProfileId", access.profileId).eq("fromKit", undefined)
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

async function keptLines(
	ctx: QueryCtx,
	access: MemoryAccess,
	row: Doc<"memory_profiles">,
	now: number
): Promise<AdminLine[]> {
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

const ADMIN_FOLLOW_UPS = 50;
const ADMIN_FOLLOW_UPS_READ = 4 * ADMIN_FOLLOW_UPS;
const OUTCOMES_PER_CARD = 5;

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
		.take(ADMIN_FOLLOW_UPS_READ + 1);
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
			stressExperiment,
			...rest
		} = card;
		const anchorItem = await judge(card.anchorItemId);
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

async function restsOnUnkept(
	ctx: QueryCtx,
	access: Pick<MemoryAccess, "personalMemory" | "profileId" | "since">,
	card: Doc<"follow_up_cards">
): Promise<boolean> {
	if (card.tier === "acute") {
		return true;
	}
	return !(await cardRecitable(ctx, access, card));
}
