import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { calendarDay, checkInDate, checkInDueAt, HOUR_MS } from "./eventPolicy";
import { memoryAccess, reachableItem, timezoneOf } from "./gate";
import type { MemoryItemEvent } from "./itemValidators";

// =============================================================
// EVENT CHECK-INS (#1084, spec #1073): a memory item with a day (an upcoming
// event; #1087 adds anticipated moments) makes an outreach candidate for
// that day, an `event_check_ins` row. The sweep asks the memory gate whether
// the item may still be reached for (forgotten, changed, expired, memory off,
// a session later found a crisis: never), and hands what may to the outreach
// router, which decides whether and where it goes. The delivery asks the
// gate again before it sends (outreach/deliver.ts).
// =============================================================

/** The item types a check-in is made for. #1087 adds its own. */
export const CHECK_IN_TYPES: ReadonlySet<Doc<"memory_items">["type"]> = new Set(
	["upcoming_event"]
);

/** How late a check-in may still go: a missed morning isn't sent at night. */
export const CHECK_IN_STALE_MS = 12 * HOUR_MS;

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
 * whose morning is long gone, makes nothing. A yearly event plans its next.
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
				await ctx.runMutation(internal.outreach.enqueue.enqueue, {
					content: CHECK_IN_CONTENT,
					dedupeKey: `event_check_in:${item.chainId ?? item._id}:${row.date}`,
					emotionalProfileId: row.emotionalProfileId,
					intent: "event_check_in",
					moment: { itemId: item._id, kind: "memory_item" },
					provenance: { triggerReason: "event_check_in" },
				});
			}
			// A yearly event's next, even one out of reach today: an undone
			// forget or a version given back still has its day next year.
			// The purge that deletes the item deletes its check-ins.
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
