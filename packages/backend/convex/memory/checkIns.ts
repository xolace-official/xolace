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
	MOMENT_TELEGRAM_CONTENT,
	momentEventCheckInContent,
	momentEventCheckInDate,
	momentFresh,
	momentHour,
	USER_MOMENT_GAP_DAYS,
} from "./momentPolicy";

export const CHECK_IN_TYPES: ReadonlySet<Doc<"memory_items">["type"]> = new Set(
	["upcoming_event", "anticipated_moment"]
);

export const CHECK_IN_STALE_MS = 12 * HOUR_MS;

export const MOMENT_STALE_MS = 3 * HOUR_MS;

const MOMENT_KEY = "event_check_in:moment:";

const MOMENT_ROUNDS = 6;

const NEAR_READ = 100;

/** Read whole by the hints asked first (`kits/checkInHint.ts`). */
export const SWEEP_BATCH = 100;

/** A due check-in whose push hints at a kit item, and the tools that fitted it. */
export const kitHintValidator = v.object({
	fitting: v.array(v.id("memory_items")),
	rowId: v.id("event_check_ins"),
});

export const CHECK_IN_CONTENT = {
	body: "Today's the day you mentioned. I'm thinking of you, and I'm here if you want to talk.",
} as const;

export const DAY_AFTER_CONTENT = {
	body: "Yesterday was the day you mentioned. How did it go? I'm here if you want to talk.",
} as const;

/**
 * The morning after's first line on Telegram: it asks nothing, since the
 * check-in's question ("How did it go?") shows under it once revealed.
 */
export const DAY_AFTER_TELEGRAM_CONTENT = {
	body: "Yesterday was the day you mentioned. I'm thinking of you, and I'm here if you want to talk.",
} as const;

export interface NamedEvent {
	event: MemoryItemEvent;
	plus: boolean;
	text: string;
}

export function sayableName({
	event,
	plus,
	text,
}: NamedEvent): string | undefined {
	const { name } = event;
	if (!(plus && name)) {
		return;
	}
	return touchesCare([name, text]) ? undefined : name;
}

export function dayOfContent(item: NamedEvent): { body: string } {
	const name = sayableName(item);
	return name
		? {
				body: `Today's ${name}. I'm thinking of you, and I'm here if you want to talk.`,
			}
		: CHECK_IN_CONTENT;
}

export function dayAfterContent(item: NamedEvent): { body: string } {
	const name = sayableName(item);
	return name
		? { body: `How did ${name} go yesterday? I'm here if you want to talk.` }
		: DAY_AFTER_CONTENT;
}

const asksHowItWent = (item: {
	event: MemoryItemEvent;
	type: Doc<"memory_items">["type"];
}) => item.type === "upcoming_event" && item.event.recurs !== "yearly";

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
	const { moment } = item;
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

const momentKeyOf = (
	item: Pick<Doc<"memory_items">, "_id" | "chainId">,
	date: string
) => `${MOMENT_KEY}${item.chainId ?? item._id}:${date}`;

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

export async function toldOnOf(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	toldAt: number
): Promise<string> {
	return calendarDay(toldAt, await timezoneOf(ctx, profileId));
}

export const sweep = internalMutation({
	args: {
		/** The due check-ins whose push says there's one thing to try (#1252). */
		hints: v.optional(v.array(kitHintValidator)),
	},
	handler: async (ctx, { hints }) => {
		const now = Date.now();
		const hinted = new Map(hints?.map((h) => [h.rowId, h.fitting]));
		const due = await ctx.db
			.query("event_check_ins")
			.withIndex("by_dueAt", (q) => q.lte("dueAt", now))
			.take(SWEEP_BATCH);
		const ordered = [...due].sort(
			(a, b) => Number(a.kind === "day_after") - Number(b.kind === "day_after")
		);
		for (const row of ordered) {
			await ctx.db.delete("event_check_ins", row._id);
			if (row.kind === "day_after") {
				await sweepDayAfter(ctx, row, now);
				continue;
			}
			const planned = await ctx.db.get("memory_items", row.itemId);
			if (planned?.moment) {
				await sweepMoment(ctx, row, planned, {
					kitHint: hinted.get(row._id),
					now,
				});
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
					kitHint: hinted.get(row._id),
					moment: {
						checkIn: { date: row.date, kind: "day_of" },
						itemId: item._id,
						kind: "memory_item",
						until,
					},
					provenance: { triggerReason: "event_check_in" },
					variants: { telegram: CHECK_IN_CONTENT },
				});
			}
			if (!planned.latest) {
				continue;
			}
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
			await ctx.scheduler.runAfter(0, internal.kits.checkInHint.sweep, {});
		}
		return null;
	},
	returns: v.null(),
});

async function plusOf(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const profile = await ctx.db.get("emotional_profiles", profileId);
	return profile !== null && (await hasPremium(ctx, profile));
}

const CAME_BACK_READ = 50;

const TALK_LINES_READ = 100;

export async function cameBackSince(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	since: number
): Promise<boolean> {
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

export const dayAfterKeyOf = (
	item: Pick<Doc<"memory_items">, "_id" | "chainId">,
	date: string
) => `event_check_in:day_after:${item.chainId ?? item._id}:${date}`;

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
		moment: {
			cameBackFrom: dayBegan,
			checkIn: { date: row.date, kind: "day_after" },
			itemId: item._id,
			kind: "memory_item",
			until: checkInDueAt(plusDays(row.date, 2), timezone, 0) - 1,
		},
		provenance: { triggerReason: "event_check_in" },
		variants: { telegram: DAY_AFTER_TELEGRAM_CONTENT },
	});
}

async function sweepMoment(
	ctx: MutationCtx,
	row: Doc<"event_check_ins">,
	planned: Doc<"memory_items">,
	{ kitHint, now }: { kitHint?: Id<"memory_items">[]; now: number }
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
			kitHint,
			moment: {
				checkIn: { date: row.date, kind: "moment" },
				itemId: item._id,
				kind: "memory_item",
				until: row.dueAt + MOMENT_STALE_MS,
			},
			provenance: { triggerReason: "event_check_in" },
			variants: { telegram: MOMENT_TELEGRAM_CONTENT },
		});
	}
	await planMomentEventCheckIn(
		ctx,
		planned,
		now,
		isEventDate(row.date) ? row.date : undefined
	);
}

const PENDING_CARDS_READ = 5;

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
