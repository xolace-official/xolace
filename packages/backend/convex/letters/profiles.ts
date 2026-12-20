import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { localDayKey } from "../streaks/activityLog";
import { profileTimezone } from "../streaks/state";
import { WAITING_MAX } from "./rules";

const LOCALE_SEPARATOR = /[-_]/;
const LANGUAGE_CODE = /^[a-z]{2,3}$/;

export function letterProfileOf(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<Doc<"letter_profiles"> | null> {
	return ctx.db
		.query("letter_profiles")
		.withIndex("by_profile", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.unique();
}

export async function ensureLetterProfile(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<Doc<"letter_profiles">> {
	const existing = await letterProfileOf(ctx, emotionalProfileId);
	if (existing) {
		return existing;
	}
	const id = await ctx.db.insert("letter_profiles", {
		emotionalProfileId,
		lastReceivedAt: 0,
		pool: "out",
		tiebreak: Math.random(),
	});
	const made = await ctx.db.get("letter_profiles", id);
	if (!made) {
		throw new Error("letter_profiles insert vanished");
	}
	return made;
}

export function languageOfLocale(
	locale: string | undefined
): string | undefined {
	const code = locale?.trim().toLowerCase().split(LOCALE_SEPARATOR)[0];
	return code && LANGUAGE_CODE.test(code) ? code : undefined;
}

export async function senderToday(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
): Promise<string> {
	return localDayKey(now, await profileTimezone(ctx, profile));
}

async function waitingCount(
	ctx: QueryCtx,
	senderProfileId: Id<"emotional_profiles">
): Promise<number> {
	let count = 0;
	for (const status of ["waiting", "unchecked"] as const) {
		const rows = await ctx.db
			.query("letters")
			.withIndex("by_sender_status", (q) =>
				q.eq("senderProfileId", senderProfileId).eq("status", status)
			)
			.take(WAITING_MAX);
		count += rows.length;
	}
	return count;
}

export async function writeLimitOf(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	letterProfile: Doc<"letter_profiles"> | null,
	now: number
): Promise<"today" | "three" | null> {
	if (
		letterProfile?.lastSentDay !== undefined &&
		letterProfile.lastSentDay === (await senderToday(ctx, profile, now))
	) {
		return "today";
	}
	if ((await waitingCount(ctx, profile._id)) >= WAITING_MAX) {
		return "three";
	}
	return null;
}
