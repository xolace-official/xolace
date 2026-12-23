import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { effectiveAgeStatus } from "../age/status";
import {
	SUPPRESSED_THEMES,
	TAP_ONLY_ENTRY_TYPES,
} from "../lib/xolacerSuggestion";
import { ESCALATION_HOLD_MS, followUpHoldMs } from "../outreach/escalationHold";
import { quietWindowEndsAt } from "../outreach/quietWindow";
import { letterAimOf } from "./aims";
import { languageOfLocale, letterProfileOf } from "./profiles";
import {
	DAY_MS,
	FOLLOW_UP_LOOK_AGAIN_MS,
	FOLLOW_UP_PROBE_MAX,
	HEAVIER_FROM,
	METADATA_FRESH_DAYS,
	RECIPIENT_REST_DAYS,
} from "./rules";

const OPEN_FOLLOW_UP = ["pending", "ready", "shown", "superseded"] as const;

const OUT = {
	aim: undefined,
	band: undefined,
	metadataAt: undefined,
	pool: "out",
	poolCheckAt: undefined,
} as const;

async function unmatchable(
	ctx: MutationCtx,
	metadata: Doc<"emotional_metadata">
): Promise<boolean> {
	if (
		metadata.safeguardLevel === "elevated" ||
		metadata.safeguardLevel === "crisis"
	) {
		return true;
	}
	if (
		metadata.thematicTags.some((tag) =>
			SUPPRESSED_THEMES.has(tag.toLowerCase())
		)
	) {
		return true;
	}
	const session = await ctx.db.get("sessions", metadata.sessionId);
	return TAP_ONLY_ENTRY_TYPES.has(session?.entryType ?? "open_prompt");
}

export async function mayReceive(
	ctx: MutationCtx,
	row: Doc<"letter_profiles">
): Promise<boolean> {
	if (row.optIn !== "yes") {
		return false;
	}
	const profile = await ctx.db.get(
		"emotional_profiles",
		row.emotionalProfileId
	);
	if (!profile || profile.dataWipeInProgress) {
		return false;
	}
	const user = await ctx.db
		.query("users")
		.withIndex("by_emotional_profile", (q) =>
			q.eq("emotionalProfileId", profile._id)
		)
		.unique();
	if (user?.accountStatus !== "active") {
		return false;
	}
	return (
		(await effectiveAgeStatus(ctx, { profile, user }, Date.now())) === "adult"
	);
}

async function hasOpenHardFollowUp(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	now: number
): Promise<boolean> {
	for (const status of OPEN_FOLLOW_UP) {
		const holds = (card: Doc<"follow_up_cards">) =>
			status !== "superseded" || card.createdAt + followUpHoldMs(card) > now;
		const escalated = ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_escalation_status", (q) =>
				q
					.eq("emotionalProfileId", emotionalProfileId)
					.eq("escalationDerived", true)
					.eq("status", status)
			)
			.order("desc");
		for await (const card of escalated) {
			if (holds(card)) {
				return true;
			}
			if (card._creationTime <= now - ESCALATION_HOLD_MS) {
				break;
			}
		}
		const newest = await ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_status", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId).eq("status", status)
			)
			.order("desc")
			.take(FOLLOW_UP_PROBE_MAX);
		if (newest.some((card) => card.tier === "acute" && holds(card))) {
			return true;
		}
	}
	return false;
}

export async function awayUntil(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	now: number
): Promise<number | null> {
	const preferences = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.unique();
	const quietEnds = quietWindowEndsAt(preferences?.notifications, now);
	if (quietEnds !== null) {
		return quietEnds;
	}
	return (await hasOpenHardFollowUp(ctx, emotionalProfileId, now))
		? now + FOLLOW_UP_LOOK_AGAIN_MS
		: null;
}

async function patchRow(
	ctx: MutationCtx,
	row: Doc<"letter_profiles">,
	fields: Partial<Doc<"letter_profiles">>
): Promise<void> {
	const changed = (Object.keys(fields) as (keyof typeof fields)[]).some(
		(key) => row[key] !== fields[key]
	);
	if (changed) {
		await ctx.db.patch("letter_profiles", row._id, fields);
	}
}

export async function refreshPool(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	now: number
): Promise<void> {
	const row = await letterProfileOf(ctx, emotionalProfileId);
	if (!row) {
		return;
	}
	const language = row.language ?? languageOfLocale(row.locale);
	const metadata = await ctx.db
		.query("emotional_metadata")
		.withIndex("by_profile_createdAt", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.order("desc")
		.first();
	const freshUntil = (metadata?.createdAt ?? 0) + METADATA_FRESH_DAYS * DAY_MS;

	if (
		!(language && metadata && freshUntil > now) ||
		row.unopenedLetterId !== undefined ||
		!(await mayReceive(ctx, row)) ||
		(await unmatchable(ctx, metadata))
	) {
		await patchRow(ctx, row, OUT);
		return;
	}

	const restUntil = row.lastReceivedAt + RECIPIENT_REST_DAYS * DAY_MS;
	const back =
		restUntil > now
			? restUntil
			: await awayUntil(ctx, row.emotionalProfileId, now);
	await patchRow(ctx, row, {
		aim: letterAimOf(metadata),
		band: metadata.intensity >= HEAVIER_FROM ? "heavier" : "lighter",
		language,
		metadataAt: metadata.createdAt,
		pool: back === null ? "ready" : "out",
		poolCheckAt: back === null ? freshUntil : Math.min(back, freshUntil),
	});
}

export const refresh = internalMutation({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, args) => {
		await refreshPool(ctx, args.emotionalProfileId, Date.now());
		return null;
	},
	returns: v.null(),
});

export async function receivesLetters(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<boolean> {
	return (await letterProfileOf(ctx, emotionalProfileId))?.optIn === "yes";
}
