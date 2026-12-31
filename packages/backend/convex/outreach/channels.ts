import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { updateNotificationPrefs } from "../lib/notificationPrefs";
import type {
	ChannelPlan,
	OutreachChannel,
	OutreachIntent,
} from "./validators";

export const CHANNEL_DEFAULTS: Record<
	OutreachChannel,
	{ enabled: boolean; plan: ChannelPlan }
> = {
	email: { enabled: false, plan: "free" },
	push: { enabled: true, plan: "free" },
	telegram: { enabled: false, plan: "free" },
};

const DEFAULT_CHANNEL_ORDER: readonly OutreachChannel[] = ["push"];

const SIGN_UP_LINKED_CHANNELS: readonly OutreachChannel[] = ["email"];

export function routingOrder(
	notifications:
		| Pick<Doc<"preferences">["notifications"], "channelOrder">
		| undefined,
	signUpLinked: readonly OutreachChannel[] = SIGN_UP_LINKED_CHANNELS
): OutreachChannel[] {
	const stored = notifications?.channelOrder ?? DEFAULT_CHANNEL_ORDER;
	return [...stored, ...signUpLinked.filter((c) => !stored.includes(c))];
}

export async function putChannelFirst(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	channel: OutreachChannel
): Promise<void> {
	const prefs = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.unique();
	const order = prefs?.notifications.channelOrder ?? DEFAULT_CHANNEL_ORDER;
	await updateNotificationPrefs(ctx, emotionalProfileId, {
		channelOrder: [channel, ...order.filter((c) => c !== channel)],
	});
}

const REGION_CODE = /^[A-Za-z]{2}$/;

export function countryFromRegion(
	regionCode: string | undefined
): string | undefined {
	const code = regionCode?.trim();
	return code && REGION_CODE.test(code) ? code.toUpperCase() : undefined;
}

const CHANNEL_INTENTS: Record<OutreachChannel, ReadonlySet<OutreachIntent>> = {
	email: new Set<OutreachIntent>(["welcome"]),
	push: new Set<OutreachIntent>([
		"nudge",
		"gentle_return",
		"pattern_nudge",
		"milestone",
		"kindling_ready",
		"domain_unlock",
		"achievement",
		"daily_quote",
		"event_check_in",
		"kept_question",
	]),
	telegram: new Set<OutreachIntent>([
		"nudge",
		"gentle_return",
		"pattern_nudge",
		"daily_quote",
		"event_check_in",
		"kept_question",
	]),
};

export function channelTakesIntent(
	channel: OutreachChannel,
	intent: OutreachIntent
): boolean {
	return CHANNEL_INTENTS[channel].has(intent);
}

export async function channelConfig(
	ctx: QueryCtx,
	channel: OutreachChannel
): Promise<{ enabled: boolean; plan: ChannelPlan }> {
	const row = await ctx.db
		.query("outreach_channels")
		.withIndex("by_channel", (q) => q.eq("channel", channel))
		.unique();
	return row
		? { enabled: row.enabled, plan: row.plan }
		: CHANNEL_DEFAULTS[channel];
}

export function achievementToggle(
	notifications: Doc<"preferences">["notifications"]
): boolean {
	return notifications.achievement ?? notifications.milestone;
}
