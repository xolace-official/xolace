import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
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
// An anticipated moment's event check-in (#1087) is planned from its third
// sighting, at its part of the day, while it is still coming up
// (`memory/momentPolicy.ts`), a fortnight from its last at the soonest, and
// no nearer than a week to the user's event check-ins for other moments,
// sent or planned: a backfill that finds several at once sends them a week
// apart at most, and an old recurrence none.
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
 * What an event check-in says: lock-screen safe, so never what the event
 * was. The mirror and Talk know, and may ask how it went (memory/gate.ts).
 */
export const CHECK_IN_CONTENT = {
	body: "Today's the day you mentioned. I'm thinking of you, and I'm here if you want to talk.",
} as const;

/**
 * Plan the item's next check-in: for the event's first day after `toldOn`
 * (the day they told it, or the day of the last check-in) that is still to
 * come where they are. Nothing when none is, or one is already planned.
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
	const dueAt = checkInDueAt(date, timezone);
	if (now - dueAt > CHECK_IN_STALE_MS) {
		return;
	}
	const planned = await ctx.db
		.query("event_check_ins")
		.withIndex("by_itemId", (q) => q.eq("itemId", item.id))
		.collect();
	if (planned.some((p) => p.date === date)) {
		return;
	}
	await ctx.db.insert("event_check_ins", {
		date,
		dueAt,
		emotionalProfileId: item.emotionalProfileId,
		itemId: item.id,
	});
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
		for (const row of due) {
			await ctx.db.delete("event_check_ins", row._id);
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
			const item = await reachableItem(ctx, access, row.itemId);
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
					content: CHECK_IN_CONTENT,
					dedupeKey: `event_check_in:${item.chainId ?? item._id}:${row.date}`,
					emotionalProfileId: row.emotionalProfileId,
					intent: "event_check_in",
					moment: { itemId: item._id, kind: "memory_item", until },
					provenance: { triggerReason: "event_check_in" },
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
	const item = await reachableItem(ctx, access, row.itemId);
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
