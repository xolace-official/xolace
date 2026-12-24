import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { adminMutation } from "../lib/adminAuth";
import { hasPremium } from "../lib/premium";
import { rateLimiter } from "../lib/rateLimits";
import { routingOrder } from "../outreach/channels";
import { emailStateOf } from "../outreach/email/state";
import {
	ESCALATION_HOLD_MS,
	lastTelegramCrisisAt,
	latestHeldEscalation,
	openEscalationCard,
} from "../outreach/escalationHold";
import {
	channelIneligibility,
	isDormant,
	loadNotifications,
} from "../outreach/router";
import { DAILY_REPLY_CAP } from "../outreach/telegram/caps";
import {
	currentLink,
	identitiesOf,
	lastRevoked,
} from "../outreach/telegram/lifecycle";
import {
	channelErrorKindValidator,
	closedEmailStatusValidator,
	deliveryStatusValidator,
	ineligibilityReasonValidator,
	type OutreachChannel,
	type OutreachIntent,
	outreachChannelValidator,
	outreachIntentValidator,
	outreachOutcomeValidator,
	revokedReasonValidator,
	type SuppressedReason,
} from "../outreach/validators";
import { localDayKey } from "../streaks/activityLog";
import { profileTimezone } from "../streaks/state";
import { userByClerkId } from "./userLookup";

const DAY_MS = 24 * 3_600_000;
const OUTREACH_WINDOW_MS = 30 * DAY_MS;
const OUTREACH_LIMIT = 50;
const DELIVERIES_PER_OUTREACH = 10;

const adminSuppressedReasonValidator = v.union(
	v.literal("rate_limit"),
	v.literal("safety"),
	v.literal("dormancy"),
	v.literal("toggle_off"),
	v.literal("no_channel"),
	v.literal("account_deleted"),
	v.literal("card_closed"),
	v.literal("moment_seen"),
	v.literal("memory_gone"),
	v.literal("moment_passed"),
	v.literal("came_back"),
	v.literal("waits_its_turn")
);

const channelEntryValidator = v.object({
	channel: outreachChannelValidator,
	eligible: v.boolean(),
	emailState: v.optional(
		v.object({ changedAt: v.number(), status: closedEmailStatusValidator })
	),
	ineligibleReason: v.optional(ineligibilityReasonValidator),
	linkedAt: v.optional(v.number()),
	revokedAt: v.optional(v.number()),
	revokedReason: v.optional(revokedReasonValidator),
	status: v.union(
		v.literal("app"),
		v.literal("active"),
		v.literal("paused"),
		v.literal("revoked"),
		v.literal("not_linked")
	),
});
type ChannelEntry = Infer<typeof channelEntryValidator>;

const deliveryEntryValidator = v.object({
	attemptedAt: v.number(),
	channel: outreachChannelValidator,
	errorKind: v.optional(channelErrorKindValidator),
	isFallback: v.boolean(),
	status: deliveryStatusValidator,
});

const outreachEntryValidator = v.object({
	createdAt: v.number(),
	deliveries: v.array(deliveryEntryValidator),
	intent: outreachIntentValidator,
	outcome: outreachOutcomeValidator,
	suppressedReason: v.optional(adminSuppressedReasonValidator),
});

const suppressionValidator = v.object({
	endsAt: v.optional(v.number()),
	kind: v.union(v.literal("safety"), v.literal("dormancy")),
});
type Suppression = Infer<typeof suppressionValidator>;

const usedOfValidator = v.object({ cap: v.number(), used: v.number() });

const outreachViewValidator = v.object({
	channels: v.array(channelEntryValidator),
	outreach: v.array(outreachEntryValidator),
	suppressions: v.array(suppressionValidator),
	usage: v.object({
		aiReplies: usedOfValidator,
		telegramOutreach: usedOfValidator,
	}),
});

function adminReason(
	reason: SuppressedReason
): Infer<typeof adminSuppressedReasonValidator> {
	switch (reason) {
		case "escalation_active":
			return "safety";
		case "user_inactive":
			return "dormancy";
		default:
			return reason;
	}
}

async function telegramOutreachUsage(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
) {
	const { config, value } = await rateLimiter.getValue(
		ctx,
		"outreachTelegram",
		{ key: profileId }
	);
	return {
		cap: config.rate,
		used: Math.max(0, config.rate - Math.floor(value)),
	};
}

async function aiReplyUsage(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	identities: Doc<"channel_identities">[],
	now: number
) {
	const cap =
		DAILY_REPLY_CAP[(await hasPremium(ctx, profile)) ? "plus" : "free"];
	const day = localDayKey(now, await profileTimezone(ctx, profile));
	const counted = currentLink(identities)?.replyCount;
	const used =
		counted?.day === day && counted.emotionalProfileId === profile._id
			? counted.count
			: 0;
	return { cap, used };
}

const PROBE_INTENT: Record<OutreachChannel, OutreachIntent> = {
	email: "welcome",
	push: "nudge",
	telegram: "nudge",
};

async function channelEntries(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	telegramIdentities: Doc<"channel_identities">[],
	telegramBucketFull: boolean
): Promise<ChannelEntry[]> {
	const notifications = await loadNotifications(ctx, profile._id);
	const shown = [
		...new Set([
			...routingOrder(notifications),
			...(telegramIdentities.length > 0 ? (["telegram"] as const) : []),
		]),
	];
	const entries: ChannelEntry[] = [];
	for (const channel of shown) {
		let reason = await channelIneligibility(
			ctx,
			channel,
			{ emotionalProfileId: profile._id, intent: PROBE_INTENT[channel] },
			profile,
			notifications
		);
		if (reason === null && channel === "telegram" && telegramBucketFull) {
			reason = "bucket_full";
		}
		const eligibility = {
			eligible: reason === null,
			...(reason !== null && { ineligibleReason: reason }),
		};
		if (channel === "push") {
			entries.push({ channel, status: "app", ...eligibility });
			continue;
		}
		if (channel === "email") {
			const emailState = await emailStateOf(ctx, profile._id);
			entries.push({
				channel,
				status: "active",
				...eligibility,
				...(emailState.status !== "linked" && { emailState }),
			});
			continue;
		}
		const link =
			currentLink(telegramIdentities) ?? lastRevoked(telegramIdentities);
		entries.push(
			link
				? {
						channel,
						linkedAt: link.linkedAt,
						status: link.status,
						...(link.revokedAt !== undefined && {
							revokedAt: link.revokedAt,
						}),
						...(link.revokedReason && { revokedReason: link.revokedReason }),
						...eligibility,
					}
				: { channel, status: "not_linked", ...eligibility }
		);
	}
	return entries;
}

async function outreachEntries(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	now: number
) {
	const rows = await ctx.db
		.query("outreach")
		.withIndex("by_profile_created", (q) =>
			q
				.eq("emotionalProfileId", profileId)
				.gte("createdAt", now - OUTREACH_WINDOW_MS)
		)
		.order("desc")
		.take(OUTREACH_LIMIT);
	const entries: Infer<typeof outreachEntryValidator>[] = [];
	for (const row of rows) {
		const deliveries = await ctx.db
			.query("outreach_deliveries")
			.withIndex("by_outreach", (q) => q.eq("outreachId", row._id))
			.take(DELIVERIES_PER_OUTREACH);
		entries.push({
			createdAt: row.createdAt,
			deliveries: deliveries.map((d) => ({
				attemptedAt: d.finishedAt ?? d.createdAt,
				channel: d.channel,
				isFallback: d.isFallback,
				status: d.status,
				...(d.error && { errorKind: d.error.kind }),
			})),
			intent: row.intent,
			outcome: row.outcome,
			...(row.suppressedReason && {
				suppressedReason: adminReason(row.suppressedReason),
			}),
		});
	}
	return entries;
}

async function activeSuppressions(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	now: number
): Promise<Suppression[]> {
	const suppressions: Suppression[] = [];
	const openCard = await openEscalationCard(ctx, profile._id, now);
	const latestEvent = await latestHeldEscalation(ctx, profile._id, now);
	const heldFrom = Math.max(
		latestEvent?.createdAt ?? Number.NEGATIVE_INFINITY,
		(await lastTelegramCrisisAt(ctx, profile._id)) ?? Number.NEGATIVE_INFINITY
	);
	if (openCard) {
		suppressions.push({ kind: "safety" });
	} else if (heldFrom > now - ESCALATION_HOLD_MS) {
		suppressions.push({
			endsAt: heldFrom + ESCALATION_HOLD_MS,
			kind: "safety",
		});
	}
	if (isDormant(profile, now)) {
		suppressions.push({ kind: "dormancy" });
	}
	return suppressions;
}

/**
 * Look at one user's channels and outreach, by Clerk user id. Writes an
 * audit row (which admin, whose outreach, when) on every call, a look at a
 * user who doesn't exist included; returns null for that user.
 */
export const viewUserOutreach = adminMutation({
	args: { clerkUserId: v.string() },
	handler: async (ctx, { clerkUserId }) => {
		const now = Date.now();
		await ctx.db.insert("admin_audit_log", {
			action: "outreach_viewed",
			adminClerkUserId: ctx.identity.subject,
			at: now,
			targetClerkUserId: clerkUserId,
		});

		const user = await userByClerkId(ctx, ctx.identity.issuer, clerkUserId);
		const profile =
			user && (await ctx.db.get("emotional_profiles", user.emotionalProfileId));
		if (!profile) {
			return null;
		}

		const telegramIdentities = await identitiesOf(ctx, profile._id, "telegram");
		const telegramOutreach = await telegramOutreachUsage(ctx, profile._id);
		return {
			channels: await channelEntries(
				ctx,
				profile,
				telegramIdentities,
				telegramOutreach.used >= telegramOutreach.cap
			),
			outreach: await outreachEntries(ctx, profile._id, now),
			suppressions: await activeSuppressions(ctx, profile, now),
			usage: {
				aiReplies: await aiReplyUsage(ctx, profile, telegramIdentities, now),
				telegramOutreach,
			},
		};
	},
	returns: v.union(v.null(), outreachViewValidator),
});
