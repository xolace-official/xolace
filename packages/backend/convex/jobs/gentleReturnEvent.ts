/**
 * The gentle return and their events (#1113, spec #1102).
 *
 * A gentle return may ask how a told event went: a one-off event (never a
 * yearly one, never an anticipated moment) whose day is one to three days
 * gone in their calendar (`passedEvents` in the gate), that they have not
 * said how it went (`askedAfter`), still in reach, and that nothing else
 * asked about: no open follow-up asks about it (read through `heldAnchor`,
 * so a moved event's card counts), and no day-after event check-in
 * (`dayAfterKeyOf`) or earlier gentle return asked (each keyed by the
 * event's chain and day). It marks nothing: the mirror, Talk and Telegram
 * still ask how it went once they are back (`memory/gate.ts`, `comingUp`).
 *
 * The push names the event as the event check-ins do: only for Xolace Plus,
 * and never one touching a loss, a breakup, their health or their care
 * (`sayableName`); otherwise it asks about "the day you mentioned", as
 * Telegram always does (ADR 0005: neither the lock screen nor Telegram's
 * history is private), with no model call. Named, Haiku writes it past the
 * cold start with the one question its prompt allows, else a template. It
 * never swaps for an affirmation, keeps the `gentle_return` payload and
 * carries a `memory_item` moment (`until` the event's last kept day).
 * Provenance and `outreach_routed` carry `passed_event` (named or unnamed),
 * never the event.
 *
 * No gentle return goes on a day Xolace speaks to them about an event
 * (`eventCheckInOn`: a row due, one queued, or a follow-up's planned nudge
 * standing in for a day-after one), so they hear once.
 */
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

/** What a gentle return asks when it may not name the event. */
export const PASSED_EVENT_CONTENT = {
	body: "How did the day you mentioned go? I'm here if you want to talk.",
} as const;

/** What a gentle return asks, naming the event, when no model writes it. */
export const namedPassedEventContent = (name: string) => ({
	body: `How did ${name} go? I'm here if you want to talk.`,
});

/** A gentle return that asks about an event has a dedupe key starting so. */
const EVENT_KEY = "gentle_return:event:";

/**
 * The passed event a gentle return asks about, as the writer gets it: never
 * the item's words, its name only when a push may say it.
 */
export interface GentleReturnEvent {
	/** Days since its day, where they are: 1 to 3. */
	daysAgo: number;
	itemId: Id<"memory_items">;
	/** The dedupe key's start: the event's chain and day. */
	key: string;
	/** What the push may call it; absent: "the day you mentioned". */
	name?: string;
	/** When its asking is over: the end of the last day the event is kept. */
	until: number;
}

/** Statuses a follow-up still asks in: superseded ones stay answerable. */
const OPEN_STATUSES = ["pending", "ready", "shown", "superseded"] as const;

/** Open follow-ups read per status, newest first: far more than are kept. */
const OPEN_CARDS_READ = 20;

/**
 * The events their open follow-ups ask about, each by the version the
 * follow-up's question was written from. Read through `heldAnchor`: a card
 * whose event was forgotten, or set right since, asks its mirror instead,
 * and asks about no event. A moved event's follow-up points at its newest
 * version (#1111).
 */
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

/** The dedupe key's start for a gentle return asking about this event. */
const keyOf = (item: Doc<"memory_items">, date: string) =>
	`${EVENT_KEY}${item.chainId ?? item._id}:${date}:`;

/**
 * Whether a push already asked how it went: its day-after event check-in,
 * or an earlier gentle return, queued (sent, or held at delivery once they
 * came back or it went out of reach). One suppressed asked nothing.
 */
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

/**
 * The passed event a gentle return may ask about now, newest first, or
 * null: one `passedEvents` holds (told, one-off, passed in the last three
 * days, not asked), that no open follow-up asks about, and that no push
 * asked about yet: its day-after event check-in, or an earlier gentle
 * return.
 */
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
		// Both are the newest version of their chain, so one id is one chain.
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

/**
 * Whether a gentle return written now would go on a day Xolace speaks to
 * them about an event (`eventCheckInOn`): the day it goes, past their quiet
 * window where that defers it.
 */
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

/** The full dedupe key of one cron run's gentle return asking about it. */
export const gentleReturnEventKey = (
	event: Pick<GentleReturnEvent, "key">,
	scheduledFor: number
) => `${event.key}${scheduledFor}`;
