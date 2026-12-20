import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { sourceEventSince } from "../escalation/events";
import { followUpLifetimeMs } from "../lib/followUpCadence";
import { hasPremium } from "../lib/premium";
import { rateLimiter } from "../lib/rateLimits";
import { ADAPTERS } from "./adapters";
import {
	achievementToggle,
	channelConfig,
	channelTakesIntent,
	routingOrder,
} from "./channels";
import { emailStateOf } from "./email/state";
import { telegramConfigured } from "./telegram/bot";
import { identitiesOf } from "./telegram/lifecycle";
import type {
	FollowUpTier,
	IneligibilityReason,
	OutreachChannel,
	OutreachIntent,
	SuppressedReason,
} from "./validators";

const HOUR = 3_600_000;
export const ESCALATION_HOLD_MS = 72 * HOUR;

export const INACTIVE_THRESHOLD_MS = 30 * 24 * HOUR;

const UNRESOLVED_CARD_STATUSES = [
	"pending",
	"ready",
	"shown",
	"superseded",
] as const;

const DORMANCY_INTENTS: ReadonlySet<OutreachIntent> = new Set([
	"gentle_return",
	"pattern_nudge",
	"kindling_ready",
]);

const ESCALATION_EXEMPT_INTENTS: ReadonlySet<OutreachIntent> = new Set([
	"welcome",
]);

type Notifications = Doc<"preferences">["notifications"];

export function isDormant(
	profile: Doc<"emotional_profiles">,
	now: number
): boolean {
	return (
		profile.lastSessionAt !== undefined &&
		now - profile.lastSessionAt > INACTIVE_THRESHOLD_MS
	);
}

export interface RouteInput {
	emotionalProfileId: Id<"emotional_profiles">;
	followUpId?: Id<"follow_up_cards">;
	intent: OutreachIntent;
	tier?: FollowUpTier;
}

export async function accountDeleted(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<boolean> {
	const user = await ctx.db
		.query("users")
		.withIndex("by_emotional_profile", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.first();
	return (
		!user ||
		user.accountStatus === "deleted" ||
		user.accountStatus === "purging"
	);
}

function escalationCardHoldMs(card: Doc<"follow_up_cards">): number {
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
			if (card.createdAt + escalationCardHoldMs(card) > now) {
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

export async function escalationOrDormancy(
	ctx: QueryCtx,
	input: RouteInput,
	profile: Doc<"emotional_profiles">,
	now: number
): Promise<SuppressedReason | null> {
	if (DORMANCY_INTENTS.has(input.intent) && isDormant(profile, now)) {
		return "user_inactive";
	}
	if (ESCALATION_EXEMPT_INTENTS.has(input.intent)) {
		return null;
	}

	const nudgedCard =
		input.intent === "nudge" && input.followUpId !== undefined
			? await ctx.db.get("follow_up_cards", input.followUpId)
			: null;
	const ownCardNudge =
		nudgedCard?.escalationDerived === true &&
		(UNRESOLVED_CARD_STATUSES as readonly string[]).includes(nudgedCard.status);

	if (!ownCardNudge) {
		if (await openEscalationCard(ctx, input.emotionalProfileId, now)) {
			return "escalation_active";
		}
		if (await escalatedRecently(ctx, input.emotionalProfileId, now)) {
			return "escalation_active";
		}
	} else if (
		await telegramCrisisSince(
			ctx,
			input.emotionalProfileId,
			now - ESCALATION_HOLD_MS
		)
	) {
		return "escalation_active";
	}

	return null;
}

export function intentAllowed(
	intent: OutreachIntent,
	notifications: Notifications | undefined
): boolean {
	if (!notifications) {
		return intent === "kindling_ready" || intent === "welcome";
	}
	switch (intent) {
		case "nudge":
		case "gentle_return":
		case "event_check_in":
			return notifications.gentleReturn;
		case "pattern_nudge":
			return notifications.patternNudge;
		case "milestone":
		case "domain_unlock":
			return notifications.milestone;
		case "achievement":
			return achievementToggle(notifications);
		case "kindling_ready":
		case "welcome":
			return true;
		case "daily_quote":
			return dailyQuoteAllowed(notifications);
		default:
			return false;
	}
}

function dailyQuoteAllowed(notifications: Notifications): boolean {
	const setting = notifications.dailyQuote;
	return setting?.enabled === true || setting?.pausedAt !== undefined;
}

export function typeBucket(
	intent: OutreachIntent,
	tier: FollowUpTier | undefined
) {
	switch (intent) {
		case "welcome":
			return null;
		case "nudge":
			return tier === "acute" ? "followUpAcute" : "followUpNudge";
		case "achievement":
			return "achievement";
		case "domain_unlock":
			return "domainUnlock";
		case "kindling_ready":
			return "kindlingReady";
		case "daily_quote":
			return "dailyQuote";
		case "event_check_in":
			return "eventCheckIn";
		default:
			return "notification";
	}
}

export async function consumeTypeBucket(
	ctx: MutationCtx,
	input: RouteInput
): Promise<boolean> {
	const bucket = typeBucket(input.intent, input.tier);
	if (bucket === null) {
		return true;
	}
	const { ok } = await rateLimiter.limit(ctx, bucket, {
		key: input.emotionalProfileId,
	});
	if (ok && input.intent === "event_check_in") {
		await rateLimiter.limit(ctx, "notification", {
			key: input.emotionalProfileId,
		});
	}
	return ok;
}

export function isAcuteNudge(input: Pick<RouteInput, "intent" | "tier">) {
	return input.intent === "nudge" && input.tier === "acute";
}

export function quietWindowApplies(
	input: Pick<RouteInput, "intent" | "tier">,
	channel: OutreachChannel
): boolean {
	return channel !== "email" && !isAcuteNudge(input);
}

export async function channelClosed(
	ctx: QueryCtx,
	channel: OutreachChannel,
	profile: Doc<"emotional_profiles">
): Promise<"disabled" | "requires_plus" | null> {
	const config = await channelConfig(ctx, channel);
	if (!config.enabled) {
		return "disabled";
	}
	if (config.plan === "plus" && !(await hasPremium(ctx, profile))) {
		return "requires_plus";
	}
	return null;
}

export async function channelUnavailable(
	ctx: QueryCtx,
	channel: OutreachChannel,
	profile: Doc<"emotional_profiles">
): Promise<"not_configured" | "disabled" | "requires_plus" | null> {
	if (channel === "telegram" && !(await telegramConfigured(ctx))) {
		return "not_configured";
	}
	return await channelClosed(ctx, channel, profile);
}

export async function channelIneligibility(
	ctx: QueryCtx,
	channel: OutreachChannel,
	input: RouteInput,
	profile: Doc<"emotional_profiles">,
	notifications: Notifications | undefined
): Promise<IneligibilityReason | null> {
	if (!channelTakesIntent(channel, input.intent)) {
		return "intent_not_allowed";
	}
	const adapter = ADAPTERS[channel];
	if (!(adapter && (await adapter.configured(ctx)))) {
		return "not_configured";
	}
	const closed = await channelClosed(ctx, channel, profile);
	if (closed) {
		return closed;
	}

	if (channel === "push") {
		if (input.intent === "daily_quote") {
			return null;
		}
		return notifications?.enabled ? null : "push_off";
	}

	if (channel === "email") {
		const { status } = await emailStateOf(ctx, input.emotionalProfileId);
		return status === "linked" ? null : status;
	}

	const identities = await identitiesOf(ctx, input.emotionalProfileId, channel);
	if (identities.some((identity) => identity.status === "active")) {
		return null;
	}
	if (identities.some((identity) => identity.status === "paused")) {
		return "paused";
	}
	return "revoked";
}

async function consumeChannelBucket(
	ctx: MutationCtx,
	channel: OutreachChannel,
	input: RouteInput
): Promise<boolean> {
	if (channel !== "telegram") {
		return true;
	}
	const { ok } = await rateLimiter.limit(ctx, "outreachTelegram", {
		key: input.emotionalProfileId,
	});
	return ok || isAcuteNudge(input);
}

export async function pickChannel(
	ctx: MutationCtx,
	input: RouteInput,
	profile: Doc<"emotional_profiles">,
	notifications: Notifications | undefined,
	exclude: readonly OutreachChannel[] = []
): Promise<OutreachChannel | null> {
	const seen = new Set<OutreachChannel>(exclude);
	for (const channel of routingOrder(notifications)) {
		if (seen.has(channel)) {
			continue;
		}
		seen.add(channel);
		const reason = await channelIneligibility(
			ctx,
			channel,
			input,
			profile,
			notifications
		);
		if (reason === null && (await consumeChannelBucket(ctx, channel, input))) {
			return channel;
		}
	}
	return null;
}

export async function loadNotifications(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<Notifications | undefined> {
	const prefs = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.unique();
	return prefs?.notifications;
}

export async function personGates(
	ctx: QueryCtx,
	input: RouteInput,
	now: number
): Promise<
	| { held: SuppressedReason }
	| {
			held: null;
			notifications: Notifications | undefined;
			profile: Doc<"emotional_profiles">;
	  }
> {
	const profile = await ctx.db.get(
		"emotional_profiles",
		input.emotionalProfileId
	);
	if (!profile || (await accountDeleted(ctx, input.emotionalProfileId))) {
		return { held: "account_deleted" };
	}
	const held = await escalationOrDormancy(ctx, input, profile, now);
	if (held) {
		return { held };
	}
	const notifications = await loadNotifications(ctx, input.emotionalProfileId);
	if (!intentAllowed(input.intent, notifications)) {
		return { held: "toggle_off" };
	}
	return { held: null, notifications, profile };
}

export async function suppressionFor(
	ctx: QueryCtx,
	input: RouteInput,
	now: number
): Promise<SuppressedReason | null> {
	const gates = await personGates(ctx, input, now);
	if (gates.held) {
		return gates.held;
	}
	for (const channel of routingOrder(gates.notifications)) {
		const reason = await channelIneligibility(
			ctx,
			channel,
			input,
			gates.profile,
			gates.notifications
		);
		if (reason === null) {
			return null;
		}
	}
	return "no_channel";
}
