import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { followUpNudgesAbout } from "../followUps/nudge";
import { plannedNudgeGoes } from "../followUps/nudgePlan";
import { hasPremium } from "../lib/premium";
import {
	calendarDay,
	checkInDate,
	checkInDueAt,
	DAY_MS,
	HOUR_MS,
	isEventDate,
	plusDays,
} from "./eventPolicy";
import { memoryAccess, reachableItem, timezoneOf } from "./gate";
import { touchesCare } from "./itemPolicy";
import type { MemoryItemEvent, MemoryItemMoment } from "./itemValidators";
import {
	awaitsSightings,
	MOMENT_GAP_DAYS,
	momentEventCheckInContent,
	momentEventCheckInDate,
	momentFresh,
	momentHour,
	USER_MOMENT_GAP_DAYS,
} from "./momentPolicy";

// =============================================================
// EVENT CHECK-INS (#1084, spec #1073): a memory item with a day (an upcoming
// event; #1087 adds anticipated moments) makes an outreach candidate for
// that day, an `event_check_ins` row. The sweep asks the memory gate whether
// the item may still be reached for (forgotten, changed, expired, memory off,
// a session later found a crisis: never), and hands what may to the outreach
// router, which decides whether and where it goes. The delivery asks the
// gate again before it sends (outreach/deliver.ts).
//
// A one-off upcoming event also gets a day-after event check-in, the
// morning after, asking how it went, unless they came back to a session
// (the mirror flow) or Talk since its day began: the mirror and Talk ask there.
//
// An anticipated moment's event check-in (#1087) is planned from its third
// sighting, at its part of the day, while it is still coming up
// (`memory/momentPolicy.ts`), a fortnight from its last at the soonest, and
// no nearer than a week to the user's event check-ins for other moments,
// sent or planned: a backfill that finds several at once sends them a week
// apart at most, and an old recurrence none.
//
// Keeping an event plans its row for `CHECK_IN_HOUR` (09:00) their time on
// the day. The `send event check-ins` cron reads it through the gate's
// `eventCheckIn` reader and hands what is in reach to the outreach router as
// an `event_check_in` (`moment: memory_item`), then plans a yearly event's
// next while it is the newest version (one given back by a purge is planned
// again in `restoreNewest`). A day-after row has `kind: "day_after"`; a row
// without `kind` is the day's. Plus pushes name the event (`dayOfContent`,
// `dayAfterContent`); everyone else, items kept before names, and Telegram
// always (`variants.telegram`: its history outlives the lock screen, ADR
// 0005) get words that say only the day (`CHECK_IN_CONTENT`,
// `DAY_AFTER_CONTENT`).
//
// It stands down, at the sweep and before every try, once they said
// something to Xolace from the start of the event's day: a session or Talk
// begun since with their words in it, or a line of theirs in a Talk still
// going or reopened (`cameBackSince`, `moment.cameBackFrom`; outreach
// `came_back`). An empty session counts for nothing. A day's event check-ins
// go before day-after ones, in a sweep and across its batches (`dayOfDue`),
// so with one bucket a day an event on its day wins. A day-after one also
// stands down while a pending follow-up anchored on the event nudges them
// that morning (`followUpNudgesAbout`, #1110): they hear once, from the
// follow-up, at 10:00. A queued one stands down as `memory_gone` once its
// item leaves reach, and as `moment_passed` once its day is over (the day
// after, for a day-after one; `moment.until`, checked before every try, so a
// quiet-window deferral or a retry past it sends nothing; rows queued before
// #1094 have no `until`).
//
// The intent follows the gentle return toggle, skips the dormancy hold, has
// its own `eventCheckIn` bucket (one a day, day-after ones included) and also
// spends the shared `notification` one. Shipped builds get it as a
// `gentle_return`, which a tap opens on Today with its words as the banner.
// The mirror, Talk and Telegram get a short coming-up block inside the
// profile's cap. The rows go with their items (session cascade, a forget's
// purge, memory off, wipe, account deletion).
// =============================================================

/** The item types a check-in is made for. */
export const CHECK_IN_TYPES: ReadonlySet<Doc<"memory_items">["type"]> = new Set(
	["upcoming_event", "anticipated_moment"]
);

/** How late a check-in may still go: a missed morning isn't sent at night. */
export const CHECK_IN_STALE_MS = 12 * HOUR_MS;

/** How late a moment's event check-in may go: "how's tonight" is for tonight. */
export const MOMENT_STALE_MS = 3 * HOUR_MS;

/** The dedupe key of a moment's event check-in starts with this (#1087). */
const MOMENT_KEY = "event_check_in:moment:";

/** How many of a moment's rounds are tried for a free week. */
const MOMENT_ROUNDS = 6;

/**
 * How many of a user's planned event check-ins, and of their recent
 * outreach, are read to space a moment's: far more than the rate limits let
 * a user hold in a fortnight.
 */
const NEAR_READ = 100;

/** Check-ins handed to the router per sweep run. */
const SWEEP_BATCH = 100;

/**
 * What an event check-in says when the event has no name (kept before
 * names): its day, never what it was. The mirror and Talk know, and may ask
 * how it went (memory/gate.ts).
 */
export const CHECK_IN_CONTENT = {
	body: "Today's the day you mentioned. I'm thinking of you, and I'm here if you want to talk.",
} as const;

/**
 * What the day-after event check-in says when the event has no name (kept
 * before names): it asks without saying what the event was.
 */
export const DAY_AFTER_CONTENT = {
	body: "Yesterday was the day you mentioned. How did it go? I'm here if you want to talk.",
} as const;

/**
 * An event an event check-in may name: its sentence and name, and whether
 * they have Xolace Plus, the only tier whose pushes name events.
 */
export type NamedEvent = {
	event: MemoryItemEvent;
	plus: boolean;
	text: string;
};

/**
 * The name an event check-in may say: never one about a loss, a breakup,
 * their health or their care, in its name or its sentence. None for an item
 * kept before names.
 */
export function sayableName({
	event,
	plus,
	text,
}: NamedEvent): string | undefined {
	const name = event.name;
	if (!(plus && name)) {
		return;
	}
	return touchesCare([name, text]) ? undefined : name;
}

/** An event check-in's words on its day: the event by name, when it may. */
export function dayOfContent(item: NamedEvent): { body: string } {
	const name = sayableName(item);
	return name
		? {
				body: `Today's ${name}. I'm thinking of you, and I'm here if you want to talk.`,
			}
		: CHECK_IN_CONTENT;
}

/** The day-after event check-in's words: the event by name, when it may. */
export function dayAfterContent(item: NamedEvent): { body: string } {
	const name = sayableName(item);
	return name
		? { body: `How did ${name} go yesterday? I'm here if you want to talk.` }
		: DAY_AFTER_CONTENT;
}

/**
 * Whether an event gets the day-after event check-in too: a one-off upcoming
 * event. Not a yearly one (a birthday, the day someone died) for now, nor an
 * anticipated moment.
 */
const asksHowItWent = (item: {
	event: MemoryItemEvent;
	type: Doc<"memory_items">["type"];
}) => item.type === "upcoming_event" && item.event.recurs !== "yearly";

/**
 * Plan the item's next check-in: for the event's first day after `toldOn`
 * (the day they told it, or the day of the last check-in) that is still to
 * come where they are, and for a one-off event the morning after it too.
 * Nothing for one whose morning is long gone, or that is already planned.
 */
export async function planCheckIn(
	ctx: MutationCtx,
	item: {
		emotionalProfileId: Id<"emotional_profiles">;
		event: MemoryItemEvent;
		id: Id<"memory_items">;
		type: Doc<"memory_items">["type"];
	},
	toldOn: string,
	now: number
): Promise<void> {
	if (!CHECK_IN_TYPES.has(item.type)) {
		return;
	}
	const timezone = await timezoneOf(ctx, item.emotionalProfileId);
	const date = checkInDate(item.event, toldOn, calendarDay(now, timezone));
	if (!date) {
		return;
	}
	const planned = await ctx.db
		.query("event_check_ins")
		.withIndex("by_itemId", (q) => q.eq("itemId", item.id))
		.collect();
	const plan = async (dueAt: number, kind: Doc<"event_check_ins">["kind"]) => {
		if (
			now - dueAt > CHECK_IN_STALE_MS ||
			planned.some((p) => p.date === date && p.kind === kind)
		) {
			return;
		}
		await ctx.db.insert("event_check_ins", {
			date,
			dueAt,
			emotionalProfileId: item.emotionalProfileId,
			itemId: item.id,
			...(kind && { kind }),
		});
	};
	await plan(checkInDueAt(date, timezone), undefined);
	if (asksHowItWent(item)) {
		await plan(checkInDueAt(plusDays(date, 1), timezone), "day_after");
	}
}

/**
 * Plan an anticipated moment's next event check-in (#1087): none while it
 * waits for sightings, is declined or is no longer newest, none once it stops
 * coming up, none while one is planned for it, none within a fortnight of its
 * last (`lastCheckIn`, the day of it, else read off their recent outreach),
 * and none within a week of their event check-ins for other moments.
 */
export async function planMomentEventCheckIn(
	ctx: MutationCtx,
	item: Pick<
		Doc<"memory_items">,
		| "_id"
		| "chainId"
		| "emotionalProfileId"
		| "latest"
		| "seenOn"
		| "sightings"
		| "status"
		| "type"
	> & { moment?: MemoryItemMoment },
	now: number,
	lastCheckIn?: string
): Promise<void> {
	const moment = item.moment;
	if (
		!moment ||
		item.type !== "anticipated_moment" ||
		awaitsSightings(item) ||
		item.status === "declined" ||
		!item.latest
	) {
		return;
	}
	const planned = await ctx.db
		.query("event_check_ins")
		.withIndex("by_itemId", (q) => q.eq("itemId", item._id))
		.first();
	if (planned) {
		return;
	}
	const preferences = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) =>
			q.eq("emotionalProfileId", item.emotionalProfileId)
		)
		.unique();
	const timezone = preferences?.notifications.timezone;
	const hour = momentHour(moment, preferences?.notifications);
	const last =
		lastCheckIn ??
		(await lastMomentEventCheckIn(ctx, item.emotionalProfileId, item, now));
	// Its first round whose hour is still ahead and that falls a week from
	// their other moments' event check-ins; a few rounds on at most.
	let from = calendarDay(now, timezone);
	for (let round = 0; round < MOMENT_ROUNDS; round++) {
		const date = momentEventCheckInDate(
			{ lastCheckIn: last, moment, seenOn: item.seenOn },
			from
		);
		if (!date) {
			return;
		}
		const dueAt = checkInDueAt(date, timezone, hour);
		if (dueAt > now && !(await momentEventCheckInNear(ctx, item, dueAt))) {
			await ctx.db.insert("event_check_ins", {
				date,
				dueAt,
				emotionalProfileId: item.emotionalProfileId,
				itemId: item._id,
			});
			return;
		}
		from = plusDays(date, 1);
	}
}

/** A moment's event check-in's dedupe key, which names its chain and day. */
const momentKeyOf = (
	item: Pick<Doc<"memory_items">, "_id" | "chainId">,
	date: string
) => `${MOMENT_KEY}${item.chainId ?? item._id}:${date}`;

/** The day of this moment's last event check-in within a fortnight, if any. */
async function lastMomentEventCheckIn(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	item: Pick<Doc<"memory_items">, "_id" | "chainId">,
	now: number
): Promise<string | undefined> {
	const prefix = momentKeyOf(item, "");
	const recent = await ctx.db
		.query("outreach")
		.withIndex("by_profile_created", (q) =>
			q
				.eq("emotionalProfileId", profileId)
				.gt("createdAt", now - MOMENT_GAP_DAYS * DAY_MS)
		)
		.take(NEAR_READ);
	return recent
		.map((o) => o.dedupeKey)
		.filter((key): key is string => key?.startsWith(prefix) === true)
		.map((key) => key.slice(prefix.length))
		.filter(isEventDate)
		.sort()
		.at(-1);
}

/**
 * Whether an event check-in for another of their moments falls within a week
 * of `dueAt`: one planned, or one sent (or held) lately.
 */
async function momentEventCheckInNear(
	ctx: MutationCtx,
	item: Pick<Doc<"memory_items">, "_id" | "emotionalProfileId">,
	dueAt: number
): Promise<boolean> {
	const gap = USER_MOMENT_GAP_DAYS * DAY_MS;
	const planned = await ctx.db
		.query("event_check_ins")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", item.emotionalProfileId)
		)
		.take(NEAR_READ);
	for (const row of planned) {
		if (row.itemId !== item._id && Math.abs(row.dueAt - dueAt) < gap) {
			const other = await ctx.db.get("memory_items", row.itemId);
			if (other?.type === "anticipated_moment") {
				return true;
			}
		}
	}
	const sent = await ctx.db
		.query("outreach")
		.withIndex("by_profile_created", (q) =>
			q
				.eq("emotionalProfileId", item.emotionalProfileId)
				.gt("createdAt", dueAt - gap)
		)
		.take(NEAR_READ);
	return sent.some((o) => o.dedupeKey?.startsWith(MOMENT_KEY));
}

/** The calendar day an item's session was told on, where they are now. */
export async function toldOnOf(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	toldAt: number
): Promise<string> {
	return calendarDay(toldAt, await timezoneOf(ctx, profileId));
}

/**
 * Hand every check-in now due to the outreach router, each once: the row
 * goes whatever happens. One whose item the gate no longer lets through, or
 * whose morning is long gone, makes nothing. A yearly event plans its next,
 * while it is the newest version.
 */
export const sweep = internalMutation({
	args: {},
	handler: async (ctx) => {
		const now = Date.now();
		const due = await ctx.db
			.query("event_check_ins")
			.withIndex("by_dueAt", (q) => q.lte("dueAt", now))
			.take(SWEEP_BATCH);
		// The day's one: an event on its day before another's day after.
		const ordered = [...due].sort(
			(a, b) => Number(a.kind === "day_after") - Number(b.kind === "day_after")
		);
		for (const row of ordered) {
			await ctx.db.delete("event_check_ins", row._id);
			if (row.kind === "day_after") {
				await sweepDayAfter(ctx, row, now);
				continue;
			}
			// Its day, to plan the next: whether it is said is the gate's call.
			const planned = await ctx.db.get("memory_items", row.itemId);
			if (planned?.moment) {
				await sweepMoment(ctx, row, planned, now);
				continue;
			}
			if (!planned?.event) {
				continue;
			}
			const access = await memoryAccess(
				ctx,
				row.emotionalProfileId,
				"eventCheckIn"
			);
			const item = await reachableItem(ctx, access, row.itemId, now);
			if (
				item &&
				CHECK_IN_TYPES.has(item.type) &&
				now - row.dueAt <= CHECK_IN_STALE_MS
			) {
				// "Today's the day" is said on its day or not at all.
				const until =
					checkInDueAt(
						plusDays(row.date, 1),
						await timezoneOf(ctx, row.emotionalProfileId),
						0
					) - 1;
				await ctx.runMutation(internal.outreach.enqueue.enqueue, {
					content: item.event
						? dayOfContent({
								event: item.event,
								plus: await plusOf(ctx, row.emotionalProfileId),
								text: item.text,
							})
						: CHECK_IN_CONTENT,
					dedupeKey: `event_check_in:${item.chainId ?? item._id}:${row.date}`,
					emotionalProfileId: row.emotionalProfileId,
					intent: "event_check_in",
					moment: { itemId: item._id, kind: "memory_item", until },
					provenance: { triggerReason: "event_check_in" },
					// Telegram's history outlives the lock screen: never the name.
					variants: { telegram: CHECK_IN_CONTENT },
				});
			}
			// A version no longer newest plans no next: it would come due every
			// year and send nothing. One given back is planned again then
			// (`restoreNewest`).
			if (!planned.latest) {
				continue;
			}
			// A yearly event's next, even one out of reach today: an undone
			// forget still has its day next year. The purge that deletes the
			// item deletes its check-ins.
			await planCheckIn(
				ctx,
				{
					emotionalProfileId: planned.emotionalProfileId,
					event: planned.event,
					id: planned._id,
					type: planned.type,
				},
				row.date,
				now
			);
		}
		if (due.length === SWEEP_BATCH) {
			await ctx.scheduler.runAfter(0, internal.memory.checkIns.sweep, {});
		}
		return null;
	},
	returns: v.null(),
});

/** Whether they have Xolace Plus, whose event check-ins name the event. */
async function plusOf(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const profile = await ctx.db.get("emotional_profiles", profileId);
	return profile !== null && (await hasPremium(ctx, profile));
}

/**
 * Their sessions active since read to tell whether they came back, a
 * reopened earlier Talk included: far more than a day holds.
 */
const CAME_BACK_READ = 50;

/** A Talk's newest lines read for one of theirs since: a long evening's worth. */
const TALK_LINES_READ = 100;

/**
 * Whether they said something to Xolace since `since`: a session (the mirror
 * flow) or Talk begun since with their words in it, or a line of theirs since
 * in a Talk going on or reopened ("Say more"). Its mirror or companion asks how
 * the event went (memory/gate.ts), so the push need not. A session opened and
 * left empty, or a Talk they never spoke in, heard nothing.
 */
export async function cameBackSince(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	since: number
): Promise<boolean> {
	// Active since: begun since, or a Talk reopened or still going since
	// (`updatedAt` moves with its lines), however long ago it began.
	const sessions = await ctx.db
		.query("sessions")
		.withIndex("by_emotionalProfileId_and_updatedAt", (q) =>
			q.eq("emotionalProfileId", profileId).gte("updatedAt", since)
		)
		.take(CAME_BACK_READ);
	for (const s of sessions) {
		const said = (s.rawInputLength ?? 0) > 0 || Boolean(s.rawInput?.trim());
		if (s.createdAt >= since && said) {
			return true;
		}
		if (s.entryType === "talk") {
			const lines = await ctx.db
				.query("talk_turns")
				.withIndex("by_session_and_seq", (q) => q.eq("sessionId", s._id))
				.order("desc")
				.take(TALK_LINES_READ);
			if (lines.some((l) => l.role === "person" && l._creationTime >= since)) {
				return true;
			}
		}
	}
	return false;
}

/**
 * Whether another event's check-in on its day is due for them and not yet
 * swept: past a batch's end, it still goes before a day-after one.
 */
async function dayOfDue(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	now: number
): Promise<boolean> {
	const dayOf = await ctx.db
		.query("event_check_ins")
		.withIndex("by_emotionalProfileId_and_kind_and_dueAt", (q) =>
			q
				.eq("emotionalProfileId", profileId)
				.eq("kind", undefined)
				.lte("dueAt", now)
		)
		.first();
	return dayOf !== null;
}

/**
 * A day-after event check-in's dedupe key: the event's chain and day, so a
 * moved event's new version keeps it. The gentle return reads it to tell
 * whether the event was asked about already (#1113).
 */
export const dayAfterKeyOf = (
	item: Pick<Doc<"memory_items">, "_id" | "chainId">,
	date: string
) => `event_check_in:day_after:${item.chainId ?? item._id}:${date}`;

/**
 * Hand the day-after event check-in to the router, when the gate still lets
 * its item through, its morning is not long gone, they have not talked
 * to Xolace since the event's day began, and no follow-up anchored on it
 * nudges them that morning to ask how it went (#1110): they hear once. It
 * plans nothing: a one-off event has no next.
 */
async function sweepDayAfter(
	ctx: MutationCtx,
	row: Doc<"event_check_ins">,
	now: number
): Promise<void> {
	const access = await memoryAccess(
		ctx,
		row.emotionalProfileId,
		"eventCheckIn"
	);
	const item = await reachableItem(ctx, access, row.itemId, now);
	if (
		!(item?.event && asksHowItWent({ event: item.event, type: item.type })) ||
		now - row.dueAt > CHECK_IN_STALE_MS
	) {
		return;
	}
	const timezone = await timezoneOf(ctx, row.emotionalProfileId);
	const dayBegan = checkInDueAt(row.date, timezone, 0);
	if (
		(await cameBackSince(ctx, row.emotionalProfileId, dayBegan)) ||
		(await dayOfDue(ctx, row.emotionalProfileId, now)) ||
		(await followUpNudgesAbout(ctx, item, row.date, now))
	) {
		return;
	}
	await ctx.runMutation(internal.outreach.enqueue.enqueue, {
		content: dayAfterContent({
			event: item.event,
			plus: await plusOf(ctx, row.emotionalProfileId),
			text: item.text,
		}),
		dedupeKey: dayAfterKeyOf(item, row.date),
		emotionalProfileId: row.emotionalProfileId,
		intent: "event_check_in",
		// "Yesterday was the day" is said the day after or not at all.
		moment: {
			cameBackFrom: dayBegan,
			itemId: item._id,
			kind: "memory_item",
			until: checkInDueAt(plusDays(row.date, 2), timezone, 0) - 1,
		},
		provenance: { triggerReason: "event_check_in" },
		// Telegram's history outlives the lock screen: never the name.
		variants: { telegram: DAY_AFTER_CONTENT },
	});
}

/**
 * Hand an anticipated moment's event check-in to the router (#1087), when
 * the gate still lets its item through (three sightings, not declined,
 * forgotten or changed, memory on), it is still coming up and its hour is not
 * long gone. Then its next, a fortnight on at the soonest, even when it was
 * out of reach today (an undone forget, a version given back), as a yearly
 * event's: the purge that deletes the item deletes its check-ins.
 */
async function sweepMoment(
	ctx: MutationCtx,
	row: Doc<"event_check_ins">,
	planned: Doc<"memory_items">,
	now: number
): Promise<void> {
	const access = await memoryAccess(
		ctx,
		row.emotionalProfileId,
		"eventCheckIn"
	);
	const item = await reachableItem(ctx, access, row.itemId, now);
	const today = calendarDay(now, await timezoneOf(ctx, row.emotionalProfileId));
	if (
		item?.moment &&
		now - row.dueAt <= MOMENT_STALE_MS &&
		momentFresh(item.moment, item.seenOn, today)
	) {
		await ctx.runMutation(internal.outreach.enqueue.enqueue, {
			content: momentEventCheckInContent(item.moment),
			dedupeKey: momentKeyOf(item, row.date),
			emotionalProfileId: row.emotionalProfileId,
			intent: "event_check_in",
			// "How's tonight" is said near its hour or not at all.
			moment: {
				itemId: item._id,
				kind: "memory_item",
				until: row.dueAt + MOMENT_STALE_MS,
			},
			provenance: { triggerReason: "event_check_in" },
		});
	}
	await planMomentEventCheckIn(
		ctx,
		planned,
		now,
		isEventDate(row.date) ? row.date : undefined
	);
}

/** A profile holds one pending follow-up at a time; this only bounds strays. */
const PENDING_CARDS_READ = 5;

/**
 * Whether Xolace speaks to them about an event or a moment on `day`, their
 * calendar day (#1113): an event check-in due that day and not yet swept,
 * one already queued to go that day, or a follow-up's morning-after nudge
 * going that day, which stands in for the day-after event check-in it
 * holds back (#1110), even after the sweep took that row. The gentle
 * return stays away from such a day, so they hear once.
 */
export async function eventCheckInOn(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	day: string,
	timezone: string | undefined
): Promise<boolean> {
	const start = checkInDueAt(day, timezone, 0);
	const end = checkInDueAt(plusDays(day, 1), timezone, 0);
	const within = (at: number) => at >= start && at < end;
	for (const kind of [undefined, "day_after"] as const) {
		const planned = await ctx.db
			.query("event_check_ins")
			.withIndex("by_emotionalProfileId_and_kind_and_dueAt", (q) =>
				q
					.eq("emotionalProfileId", profileId)
					.eq("kind", kind)
					.gte("dueAt", start)
					.lt("dueAt", end)
			)
			.first();
		if (planned) {
			return true;
		}
	}
	// Queued from a day before at the latest: a quiet window defers by hours.
	const queued = await ctx.db
		.query("outreach")
		.withIndex("by_profile_created", (q) =>
			q.eq("emotionalProfileId", profileId).gte("createdAt", start - DAY_MS)
		)
		.take(NEAR_READ);
	const onDay = queued.filter(
		(o) => o.outcome === "queued" && within(o.sendAt ?? o.createdAt)
	);
	if (onDay.some((o) => o.intent === "event_check_in")) {
		return true;
	}
	// A follow-up's event nudge, queued: its card is no longer pending.
	for (const o of onDay) {
		const card =
			o.intent === "nudge" && o.followUpId
				? await ctx.db.get("follow_up_cards", o.followUpId)
				: null;
		if (card?.anchorKind === "event") {
			return true;
		}
	}
	const pending = await ctx.db
		.query("follow_up_cards")
		.withIndex("by_profile_status", (q) =>
			q.eq("emotionalProfileId", profileId).eq("status", "pending")
		)
		.take(PENDING_CARDS_READ);
	return pending.some(
		(card) =>
			card.nudgeAt !== undefined &&
			plannedNudgeGoes(card) &&
			within(card.nudgeAt)
	);
}

/** Delete the check-ins planned for these items (their purge). */
export async function deleteCheckIns(
	ctx: MutationCtx,
	itemIds: Id<"memory_items">[]
): Promise<void> {
	for (const itemId of itemIds) {
		const rows = await ctx.db
			.query("event_check_ins")
			.withIndex("by_itemId", (q) => q.eq("itemId", itemId))
			.collect();
		for (const row of rows) {
			await ctx.db.delete("event_check_ins", row._id);
		}
	}
}
