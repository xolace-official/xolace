import { type Infer, type ObjectType, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import {
	actionTakenValidator,
	escalationSourceValidator,
	resourceValidator,
	triggerTypeValidator,
} from "../lib/validators";
import { scheduleEscalationAlert } from "./alert";

export const CHANNEL_DEDUPE_MS = 24 * 60 * 60 * 1000;

const escalationArgs = {
	actionTaken: actionTakenValidator,
	chatConversationId: v.optional(v.id("chat_conversations")),
	emotionalProfileId: v.id("emotional_profiles"),
	followUpCardId: v.optional(v.id("follow_up_cards")),
	inboundEventId: v.optional(v.id("inbound_events")),
	resourcesPresented: v.array(v.union(v.string(), resourceValidator)),
	sessionId: v.optional(v.id("sessions")),
	source: v.optional(escalationSourceValidator),
	triggerConfidence: v.number(),
	triggerEvidence: v.string(),
	triggerType: triggerTypeValidator,
};
type EscalationArgs = ObjectType<typeof escalationArgs>;

async function existingEvent(
	ctx: MutationCtx,
	args: EscalationArgs,
	now: number
): Promise<Id<"escalation_events"> | null> {
	if (args.sessionId) {
		const bySession = await ctx.db
			.query("escalation_events")
			.withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
			.first();
		return bySession?._id ?? null;
	}
	if (args.followUpCardId) {
		const byCard = await ctx.db
			.query("escalation_events")
			.withIndex("by_card", (q) => q.eq("followUpCardId", args.followUpCardId))
			.first();
		return byCard?._id ?? null;
	}
	const since = now - CHANNEL_DEDUPE_MS;
	if (args.chatConversationId) {
		const recent = await eventsSince(ctx, args.emotionalProfileId, since);
		const inChat = recent.find(
			(e) => e.chatConversationId === args.chatConversationId
		);
		return inChat?._id ?? null;
	}
	return await sourceEventSince(
		ctx,
		args.emotionalProfileId,
		args.source ?? "session",
		since
	);
}

const eventsSince = (
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	since: number
) =>
	ctx.db
		.query("escalation_events")
		.withIndex("by_profile", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId).gte("createdAt", since)
		)
		.collect();

export async function sourceEventSince(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	source: Infer<typeof escalationSourceValidator>,
	since: number
): Promise<Id<"escalation_events"> | null> {
	const recent = await eventsSince(ctx, emotionalProfileId, since);
	return recent.find((e) => e.source === source)?._id ?? null;
}

export async function raiseEscalation(
	ctx: MutationCtx,
	args: EscalationArgs
): Promise<Id<"escalation_events">> {
	const source = args.source ?? "session";
	if (source === "session" && !args.sessionId) {
		throw new Error("A session escalation needs its sessionId.");
	}
	if (source === "chat" && !args.chatConversationId) {
		throw new Error("A chat escalation needs its conversation.");
	}
	const now = Date.now();
	const existing = await existingEvent(ctx, { ...args, source }, now);
	if (existing) {
		return existing;
	}

	const eventId = await ctx.db.insert("escalation_events", {
		actionTaken: args.actionTaken,
		createdAt: now,
		emotionalProfileId: args.emotionalProfileId,
		resourcesPresented: args.resourcesPresented,
		reviewedByHuman: false,
		source,
		triggerConfidence: args.triggerConfidence,
		triggerEvidence: args.triggerEvidence,
		triggerType: args.triggerType,
		...(args.chatConversationId && {
			chatConversationId: args.chatConversationId,
		}),
		...(args.sessionId && { sessionId: args.sessionId }),
		...(args.inboundEventId && { inboundEventId: args.inboundEventId }),
		...(args.followUpCardId && { followUpCardId: args.followUpCardId }),
	});

	if (args.sessionId) {
		await ctx.db.patch("sessions", args.sessionId, {
			escalationTriggered: true,
			updatedAt: now,
		});
	}

	await scheduleEscalationAlert(ctx, eventId);
	// A session starts its own follow-up as it ends.
	if (source === "chat") {
		await ctx.scheduler.runAfter(0, internal.followUps.chatCrisis.start, {
			eventId,
		});
	}

	return eventId;
}

/**
 * Tells staff that someone was reported as not safe. The event doesn't name them: whoever it names
 * is held back from in what Xolace sends and offers, and nothing may change for a person because
 * another reported them. So they get no follow-up either. The report says who it is.
 */
export async function raiseReported(
	ctx: MutationCtx,
	{
		conversationId,
		now,
		reportId,
	}: {
		conversationId?: Id<"chat_conversations">;
		now: number;
		reportId: Id<"moderation_reports">;
	}
): Promise<void> {
	const eventId = await ctx.db.insert("escalation_events", {
		actionTaken: "help_card_not_shown",
		chatConversationId: conversationId,
		createdAt: now,
		reportId,
		resourcesPresented: [],
		reviewedByHuman: false,
		source: "chat",
		triggerConfidence: 1,
		triggerEvidence: `Chat report ${reportId}`,
		triggerType: "reported_concern",
	});
	await scheduleEscalationAlert(ctx, eventId);
}

export const create = internalMutation({
	args: escalationArgs,
	handler: raiseEscalation,
	returns: v.id("escalation_events"),
});
