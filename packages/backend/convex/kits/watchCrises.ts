import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { KIT_WATCH } from "../lib/shared";
import {
	type CrisisGap,
	crisisFlagFields,
	type StressExperiment,
} from "./validators";
import { flagCrisis, type SaidOfCrisis } from "./watch";

/**
 * Finds a crisis in the same session as a stress experiment, or within a day of
 * one, for admin's Watch (#1255, #1198). Once a day, over the last few days, and
 * never as a crisis is recorded: what the app does then stays as it was. Watch
 * shows a flag only once its week has ended (`../admin/kitWatch.ts`), so when one
 * comes says nothing of the day someone was in crisis. A flag says which
 * item, at what moment and roughly how long between (`./watch.ts`); that it's been
 * counted is kept on the offer's own check-in, and goes with it.
 *
 * Removing the kit or the item empties the offer, so it's asked just before
 * (`flagBeforeGone`). After memory off or an erasure it's never asked, nor of a
 * crisis that comes once the item is gone.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const NEAR_MS = KIT_WATCH.crisisWithinHours * HOUR_MS;
const SOON_MS = 6 * HOUR_MS;
/** An offer and a crisis are at most two days old by the sweep after both; one more, for a missed run. */
const LOOK_BACK_MS = 72 * HOUR_MS;
/** For an offer about to be emptied: longer than one stays open. */
const GONE_LOOK_BACK_MS = 30 * DAY_MS;
const BATCH = 50;
/** As in `crons.ts`: 23:45 UTC. */
const SWEEP_MS = 23.75 * HOUR_MS;

const CRISIS_LEVELS: readonly Doc<"sessions">["safeguardLevel"][] = [
	"elevated",
	"crisis",
];

interface Found {
	crisisFirst: boolean;
	gap: CrisisGap;
}

/** The crisis in the session it was offered on, however far apart. */
async function inItsSession(
	ctx: QueryCtx,
	{ offeredAt, sessionId }: StressExperiment
): Promise<Found | null> {
	if (!sessionId) {
		return null;
	}
	const event = await ctx.db
		.query("escalation_events")
		.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
		.first();
	if (event) {
		return { crisisFirst: event.createdAt < offeredAt, gap: "same_session" };
	}
	const session = await ctx.db.get("sessions", sessionId);
	// Nothing is offered on a session already at one, so the level came after.
	return session && CRISIS_LEVELS.includes(session.safeguardLevel)
		? { crisisFirst: false, gap: "same_session" }
		: null;
}

/** When they were in crisis within a day of `at`, in a session or outside one. */
async function crisesNear(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	at: number
): Promise<number[]> {
	const [profile, events] = await Promise.all([
		ctx.db.get("emotional_profiles", profileId),
		// Two days of one person's, at most one a session, and a day
		// one a chat and one for each other source.
		ctx.db
			.query("escalation_events")
			.withIndex("by_profile", (q) =>
				q
					.eq("emotionalProfileId", profileId)
					.gte("createdAt", at - NEAR_MS)
					.lte("createdAt", at + NEAR_MS)
			)
			.collect(),
	]);
	const times = events.map((e) => e.createdAt);
	// A repeat on Telegram adds no event.
	const telegram = profile?.lastTelegramCrisisAt;
	if (telegram !== undefined && Math.abs(telegram - at) <= NEAR_MS) {
		times.push(telegram);
	}
	for await (const session of ctx.db
		.query("sessions")
		.withIndex("by_profile_time", (q) =>
			q
				.eq("emotionalProfileId", profileId)
				.gte("createdAt", at - NEAR_MS)
				.lte("createdAt", at + NEAR_MS)
		)) {
		if (!CRISIS_LEVELS.includes(session.safeguardLevel)) {
			continue;
		}
		const event = await ctx.db
			.query("escalation_events")
			.withIndex("by_session", (q) => q.eq("sessionId", session._id))
			.first();
		// With an event, its own time counts, and it was read above if it's near.
		if (!event) {
			times.push(session.createdAt);
		}
	}
	return times;
}

async function nearestCrisis(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	offer: StressExperiment
): Promise<Found | null> {
	const same = await inItsSession(ctx, offer);
	if (same) {
		return same;
	}
	const { offeredAt } = offer;
	const apart = (time: number) => Math.abs(time - offeredAt);
	const [nearest] = (await crisesNear(ctx, profileId, offeredAt)).sort(
		(a, b) => apart(a) - apart(b)
	);
	return nearest === undefined
		? null
		: {
				crisisFirst: nearest < offeredAt,
				gap: apart(nearest) < SOON_MS ? "under_6h" : "6_to_24h",
			};
}

/** What to flag of an offer with a crisis near it; null once it has been. */
async function countCrisis(
	ctx: MutationCtx,
	{ _id, emotionalProfileId, stressExperiment: offer }: Doc<"follow_up_cards">
): Promise<{ kitId: Id<"kits">; said: SaidOfCrisis } | null> {
	if (!(offer?.installId && offer.itemKey) || offer.crisisFlagged) {
		return null;
	}
	const install = await ctx.db.get("kit_installs", offer.installId);
	const kit = install && (await ctx.db.get("kits", install.kitId));
	// A kit's page leads to who made it, so their own copy is never flagged.
	if (!kit || kit.makerUserId === emotionalProfileId) {
		return null;
	}
	const found = await nearestCrisis(ctx, emotionalProfileId, offer);
	if (!found) {
		return null;
	}
	await ctx.db.patch("follow_up_cards", _id, {
		stressExperiment: { ...offer, crisisFlagged: true },
	});
	const { itemKey, moment } = offer;
	return { kitId: kit._id, said: { ...found, itemKey, moment } };
}

async function check(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">
): Promise<void> {
	const counted = await countCrisis(ctx, card);
	if (counted) {
		await flagCrisis(ctx, counted.kitId, counted.said);
	}
}

/**
 * Their copy, or one item of it, is about to go. Flagged at the next sweep and not
 * now: PostHog keeps when they removed it, and a flag that came then would say who.
 */
export async function flagBeforeGone(
	ctx: MutationCtx,
	{ _id: installId, emotionalProfileId }: Doc<"kit_installs">,
	itemKey?: string
): Promise<void> {
	const now = Date.now();
	const cards = ctx.db
		.query("follow_up_cards")
		.withIndex("by_profile_created", (q) =>
			q
				.eq("emotionalProfileId", emotionalProfileId)
				.gte("createdAt", now - GONE_LOOK_BACK_MS)
		);
	for await (const card of cards) {
		const offer = card.stressExperiment;
		if (
			offer?.installId !== installId ||
			(itemKey !== undefined && offer.itemKey !== itemKey)
		) {
			continue;
		}
		const counted = await countCrisis(ctx, card);
		if (counted) {
			const today = now - (now % DAY_MS) + SWEEP_MS;
			await ctx.scheduler.runAt(
				today > now ? today : today + DAY_MS,
				internal.kits.watchCrises.flag,
				counted
			);
		}
	}
}

const { cases: _cases, ...said } = crisisFlagFields;
export const flag = internalMutation({
	args: { kitId: v.id("kits"), said: v.object(said) },
	handler: async (ctx, args) => {
		if (await ctx.db.get("kits", args.kitId)) {
			await flagCrisis(ctx, args.kitId, args.said);
		}
		return null;
	},
	returns: v.null(),
});

/** An offer made on the session a crisis was in, maybe long before it. */
async function offerOnItsSession(
	ctx: QueryCtx,
	{ emotionalProfileId, sessionId }: Doc<"escalation_events">
): Promise<Doc<"follow_up_cards"> | null> {
	const session = sessionId && (await ctx.db.get("sessions", sessionId));
	if (!(session && emotionalProfileId)) {
		return null;
	}
	for await (const card of ctx.db
		.query("follow_up_cards")
		.withIndex("by_profile_created", (q) =>
			q
				.eq("emotionalProfileId", emotionalProfileId)
				.gte("createdAt", session.createdAt)
		)) {
		if (card.stressExperiment?.sessionId === sessionId) {
			return card;
		}
	}
	return null;
}

/** The last days' offers, then the last days' crises, a batch at a time. */
export const sweep = internalMutation({
	args: {
		cursor: v.optional(v.string()),
		of: v.optional(v.union(v.literal("offers"), v.literal("crises"))),
		since: v.optional(v.number()),
	},
	handler: async (ctx, { cursor, of = "offers", ...args }) => {
		const since = args.since ?? Date.now() - LOOK_BACK_MS;
		const page = { cursor: cursor ?? null, numItems: BATCH };
		let next: { cursor?: string; of: "offers" | "crises" } | null;
		if (of === "offers") {
			const offers = await ctx.db
				.query("follow_up_cards")
				.withIndex("by_stressExperiment_offeredAt", (q) =>
					q.gte("stressExperiment.offeredAt", since)
				)
				.paginate(page);
			for (const card of offers.page) {
				await check(ctx, card);
			}
			next = offers.isDone
				? { of: "crises" }
				: { cursor: offers.continueCursor, of };
		} else {
			const crises = await ctx.db
				.query("escalation_events")
				.withIndex("by_creation_time", (q) => q.gte("_creationTime", since))
				.paginate(page);
			for (const event of crises.page) {
				const card = await offerOnItsSession(ctx, event);
				if (card) {
					await check(ctx, card);
				}
			}
			next = crises.isDone ? null : { cursor: crises.continueCursor, of };
		}
		if (next) {
			await ctx.scheduler.runAfter(0, internal.kits.watchCrises.sweep, {
				...next,
				since,
			});
		}
		return null;
	},
	returns: v.null(),
});
