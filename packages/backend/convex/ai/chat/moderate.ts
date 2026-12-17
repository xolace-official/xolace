import { type ObjectType, v } from "convex/values";
import { internal } from "../../_generated/api";
import {
	type ActionCtx,
	internalAction,
	internalMutation,
	internalQuery,
} from "../../_generated/server";
import {
	flagStreamMessage,
	sendStreamSystemMessage,
} from "../../integrations/stream";
import { CRISIS_RESOURCES_KIND } from "../../lib/shared";
import {
	chatModerationCategoryValidator,
	conversationRoleValidator,
	safeguardLevelValidator,
} from "../../lib/validators";
import { countryOf } from "../../preferences/country";
import {
	CHAT_MODERATION_MODEL,
	extractTextFromResponse,
	getAnthropicClient,
	thinkingOff,
} from "../providers/anthropic";
import { type Resource, resourcesFor, type SafeguardLevel } from "../safeguard";
import {
	buildChatModerationPrompt,
	CHAT_MODERATION_VERSION,
	parseChatModerationResponse,
} from "./classify";

/** The custom `kind` the client's `MessageSystem` override renders as a card. */
// biome-ignore lint/performance/noBarrelFile: CRISIS_RESOURCES_KIND moved to lib/shared and stays importable here under its old name (packages/backend/AGENTS.md, Public surface).
export { CRISIS_RESOURCES_KIND } from "../../lib/shared";

/** Which resource set a level earns in a DM. `elevated` gets the support set —
 * the same threshold at which the reflect flow shows resources. `country` is
 * the sender's, whose words earned the card; unknown gets the fallback. */
export function crisisResourcesFor(
	level: SafeguardLevel,
	country?: string | null
): Resource[] | null {
	if (level === "crisis" || level === "elevated") {
		return resourcesFor(level === "crisis" ? "crisis" : "support", country);
	}
	return null;
}

/** The country of the side that sent the moderated message. */
export const senderCountry = internalQuery({
	args: {
		conversationId: v.id("xolacer_conversations"),
		senderRole: conversationRoleValidator,
	},
	handler: async (ctx, { conversationId, senderRole }) => {
		const conversation = await ctx.db.get(
			"xolacer_conversations",
			conversationId
		);
		if (!conversation) {
			return null;
		}
		const profileId =
			senderRole === "user"
				? conversation.userProfileId
				: conversation.xolacerProfileId;
		return (await countryOf(ctx, profileId)) ?? null;
	},
	returns: v.union(v.null(), v.string()),
});

/**
 * The post-delivery lane (#344). Scheduled by the Stream webhook after the
 * push has been scheduled, so a failure here can never delay a notification.
 * One model call per qualifying message; the verdict row is the only thing
 * written, and the message text is never stored.
 */
export const moderateChatMessage = internalAction({
	args: {
		conversationId: v.id("xolacer_conversations"),
		senderRole: conversationRoleValidator,
		streamChannelId: v.string(),
		streamMessageId: v.string(),
		text: v.string(),
	},
	handler: async (ctx, args) => {
		// A redelivered webhook that slipped past the `x-webhook-id` guard (header
		// dropped) still costs nothing here.
		const seen: boolean = await ctx.runQuery(
			internal.ai.chat.moderate.hasVerdict,
			{
				streamMessageId: args.streamMessageId,
			}
		);
		if (seen) {
			return null;
		}

		const prompt = buildChatModerationPrompt(args.text, args.senderRole);
		const response = await getAnthropicClient().messages.create({
			max_tokens: 200,
			messages: [{ content: prompt.user, role: "user" }],
			model: CHAT_MODERATION_MODEL,
			system: prompt.system,
			thinking: thinkingOff(CHAT_MODERATION_MODEL),
		});
		const verdict = parseChatModerationResponse(
			extractTextFromResponse(response)
		);

		const categories = (["harassment", "spam", "contact"] as const).filter(
			(c) => verdict[c]
		);

		await deliverVerdict(ctx, {
			attempt: 0,
			categories,
			confidence: verdict.confidence,
			conversationId: args.conversationId,
			level: verdict.crisis,
			senderRole: args.senderRole,
			streamChannelId: args.streamChannelId,
			streamMessageId: args.streamMessageId,
		});
		return null;
	},
	returns: v.null(),
});

const deliveryArgs = {
	attempt: v.number(),
	categories: v.array(chatModerationCategoryValidator),
	confidence: v.number(),
	conversationId: v.id("xolacer_conversations"),
	level: safeguardLevelValidator,
	senderRole: conversationRoleValidator,
	streamChannelId: v.string(),
	streamMessageId: v.string(),
};
type DeliveryArgs = ObjectType<typeof deliveryArgs>;

/** Attempts 0..MAX-1; backoff doubles from this base between them. */
const MAX_DELIVERY_ATTEMPTS = 5;
const DELIVERY_BACKOFF_MS = 30_000;

/**
 * Effects before the row: the verdict is recorded only once the card and the
 * flag have landed, so a Stream outage never leaves a row that says "done"
 * over a card that never arrived. A failed attempt reschedules itself through
 * the scheduler (durable) a bounded number of times; the card carries a
 * message id derived from the moderated message, so a retry that lands twice
 * is a Stream duplicate — accepted as delivered — not a second card.
 */
async function deliverVerdict(
	ctx: ActionCtx,
	args: DeliveryArgs
): Promise<void> {
	try {
		const resources = crisisResourcesFor(
			args.level,
			args.level === "crisis" || args.level === "elevated"
				? await ctx.runQuery(internal.ai.chat.moderate.senderCountry, {
						conversationId: args.conversationId,
						senderRole: args.senderRole,
					})
				: null
		);
		if (resources) {
			await sendStreamSystemMessage(args.streamChannelId, {
				id: `${CRISIS_RESOURCES_KIND}_${args.streamMessageId}`,
				kind: CRISIS_RESOURCES_KIND,
				level: args.level,
				resources,
				// Fallback for a client without the card override.
				text: "Support is available — see the resources below.",
			});
		}
		if (args.categories.length > 0) {
			await flagStreamMessage(args.streamMessageId, args.categories.join(","));
		}
	} catch (error) {
		const next = args.attempt + 1;
		if (next >= MAX_DELIVERY_ATTEMPTS) {
			throw error;
		}
		console.warn(
			`chat moderation delivery attempt ${next} failed, retrying`,
			error
		);
		await ctx.scheduler.runAfter(
			DELIVERY_BACKOFF_MS * 2 ** args.attempt,
			internal.ai.chat.moderate.retryDelivery,
			{ ...args, attempt: next }
		);
		return;
	}

	const { attempt: _attempt, streamChannelId: _channel, ...verdict } = args;
	await ctx.runMutation(internal.ai.chat.moderate.recordVerdict, verdict);
}

export const retryDelivery = internalAction({
	args: deliveryArgs,
	handler: async (ctx, args) => {
		await deliverVerdict(ctx, args);
		return null;
	},
	returns: v.null(),
});

export const hasVerdict = internalQuery({
	args: { streamMessageId: v.string() },
	handler: async (ctx, { streamMessageId }) => {
		const row = await ctx.db
			.query("chat_moderation_events")
			.withIndex("by_messageId", (q) =>
				q.eq("streamMessageId", streamMessageId)
			)
			.unique();
		return row !== null;
	},
	returns: v.boolean(),
});

/** Inserts once per message — a row already there is left alone. */
export const recordVerdict = internalMutation({
	args: {
		categories: v.array(chatModerationCategoryValidator),
		confidence: v.number(),
		conversationId: v.id("xolacer_conversations"),
		level: safeguardLevelValidator,
		senderRole: conversationRoleValidator,
		streamMessageId: v.string(),
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db
			.query("chat_moderation_events")
			.withIndex("by_messageId", (q) =>
				q.eq("streamMessageId", args.streamMessageId)
			)
			.unique();
		if (existing) {
			return null;
		}
		await ctx.db.insert("chat_moderation_events", {
			...args,
			createdAt: Date.now(),
			modelVersion: CHAT_MODERATION_VERSION,
		});
		return null;
	},
	returns: v.null(),
});
