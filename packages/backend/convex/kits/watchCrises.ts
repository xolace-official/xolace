import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { KIT_WATCH } from "../lib/shared";
import type { CrisisGap, StressExperiment } from "./validators";
import { flagCrisis } from "./watch";

/**
 * Finds a crisis in the same session as a stress experiment, or within a day of
 * one, for admin's Watch (#1255, #1198). Once a day, over the last few days, and
 * never as a crisis is recorded: what the app does then stays as it was, and when
 * a flag comes says nothing of the hour someone was in crisis. A flag says which
 * item, at what moment and roughly how long between (`./watch.ts`); that it's been
 * counted is kept on the offer's own check-in, and goes with it.
 *
 * An offer whose item is gone by then (memory off, or removed) names nothing any
 * more, and isn't flagged.
 */

const HOUR_MS = 3_600_000;
const NEAR_MS = KIT_WATCH.crisisWithinHours * HOUR_MS;
const SOON_MS = 6 * HOUR_MS;
/** An offer and a crisis are at most two days old by the sweep after both; one more, for a missed run. */
const LOOK_BACK_MS = 72 * HOUR_MS;
const BATCH = 50;

const LEVELS: readonly Doc<"sessions">["safeguardLevel"][] = [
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
	return session && LEVELS.includes(session.safeguardLevel)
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
		// Two days of one person's, at most one a session and one a source a day.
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
		if (!LEVELS.includes(session.safeguardLevel)) {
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

/** Flags an offer with a crisis near it, once. */
async function check(
	ctx: MutationCtx,
	{ _id, emotionalProfileId, stressExperiment: offer }: Doc<"follow_up_cards">
): Promise<void> {
	if (!(offer?.installId && offer.itemKey) || offer.crisisFlagged) {
		return;
	}
	const install = await ctx.db.get("kit_installs", offer.installId);
	const kit = install && (await ctx.db.get("kits", install.kitId));
	// A kit's page leads to who made it, so their own copy is never flagged.
	if (!kit || kit.makerUserId === emotionalProfileId) {
		return;
	}
	const found = await nearestCrisis(ctx, emotionalProfileId, offer);
	if (!found) {
		return;
	}
	await flagCrisis(ctx, kit._id, {
		...found,
		itemKey: offer.itemKey,
		moment: offer.moment,
	});
	await ctx.db.patch("follow_up_cards", _id, {
		stressExperiment: { ...offer, crisisFlagged: true },
	});
}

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
