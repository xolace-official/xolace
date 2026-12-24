import type { Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type {
	AnchorAnswer,
	AnchorKind,
	AnchorVersion,
	CheckInKind,
} from "../followUps/anchors";
import type {
	ResolveSource,
	userResponseValidator,
} from "../followUps/resolve";
import type { MakerType } from "../kits/validators";
import { hasPremium } from "../lib/premium";
import { type ToolItemKind, toolOrigin } from "../memory/analytics";
import { posthog } from "../posthog";
import type { WebhookDrift } from "./telegram/bot";
import type {
	ChannelErrorKind,
	FollowUpTier,
	inboundKindValidator,
	linkSourceValidator,
	OutreachChannel,
	OutreachIntent,
	OutreachProvenance,
	revokedReasonValidator,
	SuppressedReason,
} from "./validators";

type Plan = "free" | "plus";
type RevokedReason = Infer<typeof revokedReasonValidator>;

interface OutreachEvents {
	channel_linked: {
		$set: { telegram_linked: true };
		channel: OutreachChannel;
		plan: Plan;
		relink: boolean;
		source: LinkSource;
	};
	channel_unlinked: {
		$set?: { telegram_linked: false };
		channel: OutreachChannel;
		days_linked: number;
		reason: RevokedReason;
	};
	check_in_event_moved: {
		days_moved: number;
		escalation_derived: boolean;
		nudge_planned: boolean;
		plan: Plan;
		tier: FollowUpTier;
		version: AnchorVersion;
	};
	follow_up_resolved: {
		anchor_answer?: AnchorAnswer;
		anchor_kind: AnchorKind;
		check_in_kind?: CheckInKind;
		/** "Don't check in about this": the moment declined as it closed. */
		declined?: true;
		escalation_derived: boolean;
		/** What the asked tool opens; with `tool_origin`, on a tool anchor only. */
		item_kind?: ToolItemKind;
		/** The kit a kit tool came from: coarse, never which. */
		kit_source?: "shelf" | "link_only";
		maker_type?: MakerType;
		nudge_channel: OutreachChannel | "none";
		origin?: "event_check_in";
		plan: Plan;
		response: Infer<typeof userResponseValidator>;
		surface: ResolveSource;
		tier: FollowUpTier;
		tool_origin?: "own" | "kit";
	};
	outreach_delivery: {
		channel: OutreachChannel;
		error_kind?: ChannelErrorKind;
		intent: OutreachIntent;
		is_fallback: boolean;
		status: "delivered" | "failed";
	};
	outreach_routed: {
		channel?: OutreachChannel;
		intent: OutreachIntent;
		/**
		 * An event check-in queued as a push with the kit hint (#1252). Not that
		 * the hint was said: sending may drop it, or fall back to Telegram.
		 */
		kit_hint?: true;
		outcome: "routed" | "deferred" | "suppressed" | "no_channel";
		passed_event?: "named" | "unnamed";
		suppressed_by?: "escalation" | "dormancy" | "rate_limit";
		tier?: FollowUpTier;
	};
	telegram_inbound: {
		kind: Infer<typeof inboundKindValidator>;
		outcome: "ai_reply" | "cap_reached" | "stale_card" | "stranger";
		plan?: Plan;
	};
	telegram_webhook_drift: {
		pending_update_count: number;
		problems: WebhookDrift[];
	};
}
export type OutreachEvent = keyof OutreachEvents;

type LinkSource = Infer<typeof linkSourceValidator>;

const PERSONLESS = "$process_person_profile";

export const OUTREACH_EVENT_KEYS = {
	channel_linked: ["$set", "channel", "plan", "relink", "source"],
	channel_unlinked: ["$set", "channel", "days_linked", "reason"],
	check_in_event_moved: [
		"days_moved",
		"escalation_derived",
		"nudge_planned",
		"plan",
		"tier",
		"version",
	],
	follow_up_resolved: [
		"anchor_answer",
		"anchor_kind",
		"check_in_kind",
		"declined",
		"escalation_derived",
		"item_kind",
		"kit_source",
		"maker_type",
		"nudge_channel",
		"origin",
		"plan",
		"response",
		"surface",
		"tier",
		"tool_origin",
	],
	outreach_delivery: [
		"channel",
		"error_kind",
		"intent",
		"is_fallback",
		"status",
	],
	outreach_routed: [
		"channel",
		"intent",
		"kit_hint",
		"outcome",
		"passed_event",
		"suppressed_by",
		"tier",
	],
	telegram_inbound: [PERSONLESS, "kind", "outcome", "plan"],
	telegram_webhook_drift: [PERSONLESS, "pending_update_count", "problems"],
} as const satisfies {
	[E in OutreachEvent]: readonly (
		| keyof OutreachEvents[E]
		| typeof PERSONLESS
	)[];
};

type Subject = Id<"emotional_profiles"> | "telegram_stranger" | "xolace_server";

type SchedulerCtx = Parameters<typeof posthog.capture>[0];

export async function captureOutreach<E extends OutreachEvent>(
	ctx: SchedulerCtx,
	event: E,
	subject: Subject,
	properties: OutreachEvents[E] | (() => Promise<OutreachEvents[E]>)
): Promise<void> {
	try {
		const given =
			typeof properties === "function" ? await properties() : properties;
		const allowed: readonly string[] = OUTREACH_EVENT_KEYS[event];
		const kept: Record<string, unknown> = {};
		for (const [key, value] of Object.entries(given)) {
			if (value !== undefined && allowed.includes(key)) {
				kept[key] = value;
			}
		}
		if (subject === "telegram_stranger" || subject === "xolace_server") {
			kept[PERSONLESS] = false;
		}
		await posthog.capture(ctx, {
			distinctId: subject,
			event,
			properties: kept,
		});
	} catch (error) {
		console.error(`[outreach] ${event} capture failed`, error);
	}
}

export async function planOf(
	ctx: QueryCtx | MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<Plan> {
	const profile = await ctx.db.get("emotional_profiles", emotionalProfileId);
	return profile && (await hasPremium(ctx, profile)) ? "plus" : "free";
}

const SUPPRESSED_BY: Partial<
	Record<SuppressedReason, OutreachEvents["outreach_routed"]["suppressed_by"]>
> = {
	escalation_active: "escalation",
	rate_limit: "rate_limit",
	user_inactive: "dormancy",
};

export async function captureRouted(
	ctx: MutationCtx,
	input: {
		emotionalProfileId: Id<"emotional_profiles">;
		intent: OutreachIntent;
		provenance?: Pick<OutreachProvenance, "passedEvent">;
		tier?: FollowUpTier;
	},
	outcome:
		| { kind: "suppressed"; reason: SuppressedReason }
		| {
				channel: OutreachChannel;
				kind: "queued";
				deferred: boolean;
				kitHint: boolean;
		  }
): Promise<void> {
	const passedEvent = input.provenance?.passedEvent;
	const base = {
		intent: input.intent,
		...(passedEvent && { passed_event: passedEvent }),
		...(input.tier && { tier: input.tier }),
	};
	if (outcome.kind === "queued") {
		await captureOutreach(ctx, "outreach_routed", input.emotionalProfileId, {
			...base,
			channel: outcome.channel,
			...(outcome.kitHint && { kit_hint: true as const }),
			outcome: outcome.deferred ? "deferred" : "routed",
		});
		return;
	}
	if (outcome.reason === "account_deleted") {
		return;
	}
	await captureOutreach(ctx, "outreach_routed", input.emotionalProfileId, {
		...base,
		outcome: outcome.reason === "no_channel" ? "no_channel" : "suppressed",
		suppressed_by: SUPPRESSED_BY[outcome.reason],
	});
}

export async function captureDelivery(
	ctx: MutationCtx,
	delivery: Doc<"outreach_deliveries">,
	result: { status: "delivered" } | { kind: ChannelErrorKind; status: "failed" }
): Promise<void> {
	const outreach = await ctx.db.get("outreach", delivery.outreachId);
	if (!outreach) {
		return;
	}
	await captureOutreach(ctx, "outreach_delivery", outreach.emotionalProfileId, {
		channel: delivery.channel,
		intent: outreach.intent,
		is_fallback: delivery.isFallback,
		status: result.status,
		...(result.status === "failed" && { error_kind: result.kind }),
	});
}

const MAX_DELIVERIES_PER_OUTREACH = 10;
const MAX_NUDGES_PER_CARD = 20;

async function nudgeChannelOf(
	ctx: QueryCtx,
	cardId: Id<"follow_up_cards">
): Promise<OutreachChannel | "none"> {
	const nudges = await ctx.db
		.query("outreach")
		.withIndex("by_follow_up", (q) => q.eq("followUpId", cardId))
		.take(MAX_NUDGES_PER_CARD);
	let latest: { at: number; channel: OutreachChannel } | null = null;
	for (const outreach of nudges) {
		// An event check-in's message brought its card, as a nudge does (#1249).
		if (outreach.intent !== "nudge" && outreach.intent !== "event_check_in") {
			continue;
		}
		const deliveries = await ctx.db
			.query("outreach_deliveries")
			.withIndex("by_outreach", (q) => q.eq("outreachId", outreach._id))
			.take(MAX_DELIVERIES_PER_OUTREACH);
		for (const { channel, sentAt, status } of deliveries) {
			if (
				status === "sent" &&
				sentAt !== undefined &&
				(latest === null || sentAt > latest.at)
			) {
				latest = { at: sentAt, channel };
			}
		}
	}
	return latest?.channel ?? "none";
}

export async function captureResolved(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">,
	surface: ResolveSource,
	answer: {
		anchorAnswer?: AnchorAnswer;
		anchorKind: AnchorKind;
		declined?: boolean;
		response: Infer<typeof userResponseValidator>;
		tool?: Doc<"memory_items"> | null;
	}
): Promise<void> {
	const { anchorAnswer, anchorKind, declined, response, tool } = answer;
	await captureOutreach(
		ctx,
		"follow_up_resolved",
		card.emotionalProfileId,
		async () => ({
			anchor_answer: anchorAnswer,
			anchor_kind: anchorKind,
			// An event check-in's card (#1249): which one, from the stored card.
			...(card.origin && { origin: card.origin }),
			...(card.checkInKind && { check_in_kind: card.checkInKind }),
			...(declined && { declined: true as const }),
			escalation_derived: card.escalationDerived,
			nudge_channel: await nudgeChannelOf(ctx, card._id),
			plan: await planOf(ctx, card.emotionalProfileId),
			response,
			surface,
			tier: card.tier,
			...(tool && anchorKind === "tool" ? await toolOrigin(ctx, tool) : {}),
		})
	);
}

const DAY_MS = 24 * 3_600_000;

export async function captureUnlinked(
	ctx: MutationCtx,
	identity: Doc<"channel_identities">,
	reason: RevokedReason,
	stillLinked: boolean
): Promise<void> {
	if (reason === "account_deleted") {
		return;
	}
	await captureOutreach(ctx, "channel_unlinked", identity.emotionalProfileId, {
		channel: identity.channel,
		days_linked: Math.floor((Date.now() - identity.linkedAt) / DAY_MS),
		reason,
		...(!stillLinked && { $set: { telegram_linked: false as const } }),
	});
}
