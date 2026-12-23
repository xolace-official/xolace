import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { sourceEventSince } from "../escalation/events";
import { followUpLifetimeMs } from "../lib/followUpCadence";

/**
 * The 72 hours after a crisis in which nothing unasked goes out: outreach
 * (`router.ts`) and kit offers (`kits/stressExperiment.ts`). On its own, so the
 * rules can read it without loading every channel.
 */

const HOUR = 3_600_000;
export const ESCALATION_HOLD_MS = 72 * HOUR;

export const UNRESOLVED_CARD_STATUSES = [
	"pending",
	"ready",
	"shown",
	"superseded",
] as const;

export function followUpHoldMs(card: Doc<"follow_up_cards">): number {
	return Math.min(followUpLifetimeMs(card.tier), ESCALATION_HOLD_MS);
}

export async function openEscalationCard(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	now: number
): Promise<Doc<"follow_up_cards"> | null> {
	for (const status of UNRESOLVED_CARD_STATUSES) {
		const cards = ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_escalation_status", (q) =>
				q
					.eq("emotionalProfileId", emotionalProfileId)
					.eq("escalationDerived", true)
					.eq("status", status)
			)
			.order("desc");
		for await (const card of cards) {
			if (card._creationTime <= now - ESCALATION_HOLD_MS) {
				break;
			}
			if (card.createdAt + followUpHoldMs(card) > now) {
				return card;
			}
		}
	}
	return null;
}

export async function latestHeldEscalation(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	now: number
): Promise<Doc<"escalation_events"> | null> {
	return await ctx.db
		.query("escalation_events")
		.withIndex("by_profile", (q) =>
			q
				.eq("emotionalProfileId", emotionalProfileId)
				.gte("createdAt", now - ESCALATION_HOLD_MS)
		)
		.order("desc")
		.first();
}

export async function lastTelegramCrisisAt(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<number | null> {
	const profile = await ctx.db.get("emotional_profiles", emotionalProfileId);
	return profile?.lastTelegramCrisisAt ?? null;
}

export async function telegramCrisisSince(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	since: number
): Promise<boolean> {
	if (
		(await sourceEventSince(ctx, emotionalProfileId, "telegram", since)) !==
		null
	) {
		return true;
	}
	const latest = await lastTelegramCrisisAt(ctx, emotionalProfileId);
	return latest !== null && latest >= since;
}

export async function escalatedRecently(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	now: number
): Promise<boolean> {
	if ((await latestHeldEscalation(ctx, emotionalProfileId, now)) !== null) {
		return true;
	}
	const latest = await lastTelegramCrisisAt(ctx, emotionalProfileId);
	return latest !== null && latest >= now - ESCALATION_HOLD_MS;
}
