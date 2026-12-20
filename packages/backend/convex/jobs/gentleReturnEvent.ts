import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { anchorVersion } from "../followUps/eventVersion";
import { heldAnchor } from "../followUps/rewrite";
import { hasPremium } from "../lib/premium";
import { dayAfterKeyOf, eventCheckInOn, sayableName } from "../memory/checkIns";
import {
	calendarDay,
	checkInDueAt,
	EVENT_KEPT_DAYS,
	plusDays,
} from "../memory/eventPolicy";
import { type MemoryAccess, passedEvents, timezoneOf } from "../memory/gate";
import { quietWindowEndsAt } from "../outreach/quietWindow";
import { loadNotifications } from "../outreach/router";

export const PASSED_EVENT_CONTENT = {
	body: "How did the day you mentioned go? I'm here if you want to talk.",
} as const;

export const namedPassedEventContent = (name: string) => ({
	body: `How did ${name} go? I'm here if you want to talk.`,
});

const EVENT_KEY = "gentle_return:event:";

export interface GentleReturnEvent {
	daysAgo: number;
	itemId: Id<"memory_items">;
	key: string;
	name?: string;
	until: number;
}

const OPEN_STATUSES = ["pending", "ready", "shown", "superseded"] as const;

const OPEN_CARDS_READ = 20;

async function eventsAskedByFollowUps(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	now: number
): Promise<Set<Id<"memory_items">>> {
	const asked = new Set<Id<"memory_items">>();
	for (const status of OPEN_STATUSES) {
		const cards = await ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_status", (q) =>
				q.eq("emotionalProfileId", profileId).eq("status", status)
			)
			.order("desc")
			.take(OPEN_CARDS_READ);
		for (const card of cards) {
			if (card.anchorKind !== "event" || !card.anchorItemId) {
				continue;
			}
			const version = await anchorVersion(ctx, card, now);
			if ((await heldAnchor(ctx, card, now, version)).kind === "event") {
				asked.add(card.anchorItemId);
			}
		}
	}
	return asked;
}

const keyOf = (item: Doc<"memory_items">, date: string) =>
	`${EVENT_KEY}${item.chainId ?? item._id}:${date}:`;

async function askedByPush(
	ctx: QueryCtx,
	item: Doc<"memory_items">,
	date: string
): Promise<boolean> {
	const key = keyOf(item, date);
	const asked = [
		...(await ctx.db
			.query("outreach")
			.withIndex("by_dedupe", (q) =>
				q.eq("dedupeKey", dayAfterKeyOf(item, date))
			)
			.take(OPEN_CARDS_READ)),
		...(await ctx.db
			.query("outreach")
			.withIndex("by_dedupe", (q) =>
				q.gte("dedupeKey", key).lt("dedupeKey", `${key}\uffff`)
			)
			.take(OPEN_CARDS_READ)),
	];
	return asked.some((o) => o.outcome === "queued");
}

export async function eventToAskAbout(
	ctx: QueryCtx,
	access: MemoryAccess,
	now: number
): Promise<GentleReturnEvent | null> {
	const passed = await passedEvents(ctx, access, now);
	if (!passed.length) {
		return null;
	}
	const asked = await eventsAskedByFollowUps(ctx, access.profileId, now);
	for (const { date, daysAgo, item } of passed) {
		if (asked.has(item._id)) {
			continue;
		}
		if (await askedByPush(ctx, item, date)) {
			continue;
		}
		const profile = await ctx.db.get("emotional_profiles", access.profileId);
		const plus = profile !== null && (await hasPremium(ctx, profile));
		const name =
			item.event && sayableName({ event: item.event, plus, text: item.text });
		const timezone = await timezoneOf(ctx, access.profileId);
		return {
			daysAgo,
			itemId: item._id,
			key: keyOf(item, date),
			...(name ? { name } : {}),
			until: checkInDueAt(plusDays(date, EVENT_KEPT_DAYS + 1), timezone, 0) - 1,
		};
	}
	return null;
}

export async function onEventCheckInDay(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	now: number
): Promise<boolean> {
	const notifications = await loadNotifications(ctx, profileId);
	const timezone = notifications?.timezone;
	const goesAt = quietWindowEndsAt(notifications, now) ?? now;
	return await eventCheckInOn(
		ctx,
		profileId,
		calendarDay(goesAt, timezone),
		timezone
	);
}

export const gentleReturnEventKey = (
	event: Pick<GentleReturnEvent, "key">,
	scheduledFor: number
) => `${event.key}${scheduledFor}`;
