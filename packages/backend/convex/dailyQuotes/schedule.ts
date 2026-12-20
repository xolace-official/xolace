import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { localTime, onLocalHour } from "../outreach/quietWindow";
import type { DailyQuoteSetting, DailyQuoteSlot } from "./validators";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const SLOT_HOURS: Record<DailyQuoteSlot, number> = {
	afternoon: 13,
	evening: 19,
	morning: 8,
};

export const SWEEP_EVERY_MINUTES = 15;
export const SWEEP_EVERY_MS = SWEEP_EVERY_MINUTES * MINUTE;

export const LATE_LIMIT_MS = 2 * HOUR;

const FALLBACK_ZONE = "UTC";

function zoneOf(timezone: string | undefined): string {
	return timezone && localTime(timezone, 0) !== null ? timezone : FALLBACK_ZONE;
}

export function nextSlotAt(
	timezone: string | undefined,
	slot: DailyQuoteSlot,
	after: number
): number {
	const zone = zoneOf(timezone);
	const hour = SLOT_HOURS[slot];
	let from = after;
	for (let i = 0; i < 2; i++) {
		const local = localTime(zone, from);
		if (!local) {
			break;
		}
		const startOfHour = from - (from % MINUTE) - local.minute * MINUTE;
		const hoursToGo = (hour - local.hour + 24) % 24 || 24;
		const at = onLocalHour(zone, startOfHour + hoursToGo * HOUR, hour);
		if (at > after) {
			return at;
		}
		from += HOUR;
	}
	return after + 24 * HOUR;
}

export async function scheduleRowOf(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<Doc<"daily_quote_pushes"> | null> {
	return await ctx.db
		.query("daily_quote_pushes")
		.withIndex("by_profile", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.unique();
}

export async function syncDailyQuoteSchedule(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	notifications: { dailyQuote?: DailyQuoteSetting; timezone?: string }
): Promise<void> {
	const row = await scheduleRowOf(ctx, emotionalProfileId);
	const setting = notifications.dailyQuote;
	if (!setting?.enabled) {
		if (row) {
			await ctx.db.delete("daily_quote_pushes", row._id);
		}
		return;
	}
	const dueAt = nextSlotAt(
		notifications.timezone,
		setting.slot,
		Date.now() - SWEEP_EVERY_MS
	);
	if (row) {
		await ctx.db.patch("daily_quote_pushes", row._id, { dueAt });
		return;
	}
	await ctx.db.insert("daily_quote_pushes", {
		dueAt,
		emotionalProfileId,
		ignored: 0,
	});
}

export async function resetDailyQuoteBackoff(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<void> {
	const row = await scheduleRowOf(ctx, emotionalProfileId);
	if (row && row.ignored !== 0) {
		await ctx.db.patch("daily_quote_pushes", row._id, { ignored: 0 });
	}
}

export async function forgetDailyQuotePushHistory(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<void> {
	const row = await scheduleRowOf(ctx, emotionalProfileId);
	if (row) {
		await ctx.db.patch("daily_quote_pushes", row._id, {
			ignored: 0,
			lastOutreachId: undefined,
			lastQuoteId: undefined,
			lastSentAt: undefined,
		});
	}
}

export async function deleteDailyQuotePush(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<void> {
	const row = await scheduleRowOf(ctx, emotionalProfileId);
	if (row) {
		await ctx.db.delete("daily_quote_pushes", row._id);
	}
}
