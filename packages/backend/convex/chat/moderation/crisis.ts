import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../../_generated/server";
import { resourcesFor } from "../../ai/safeguard";
import { CHANNEL_DEDUPE_MS, raiseEscalation } from "../../escalation/events";
import { isCountryCode, type Resource } from "../../lib/crisisResources";
import { countryOf } from "../../preferences/country";
import { counterpartOf, membershipOf } from "../core/conversations";
import { messageById } from "../core/delivery";
import { recentPrivateCard } from "../core/privateCards";
import { givePrivateCard } from "../core/timeline";
import type { Card } from "../validators";
import { FAIL_OPEN_AFTER_MS } from "./ask";
import { signalIn } from "./rules";
import { verdictsOf } from "./verdicts";

/**
 * What follows when the check hears self-harm or a crisis (`docs/plan/chat-v1.md` §5.3).
 * It never decides whether the message is sent: it runs apart from that, so a failure here
 * costs no one their message.
 */

/** A card of a kind comes once in this time to one person in one chat, as an escalation does. */
const REPEAT_AFTER_MS = CHANNEL_DEDUPE_MS;

/** What a build that doesn't know the card shows. Placeholders until #1318. */
const FALLBACK: Record<Card["kind"], string> = {
	crisis_resources:
		"You don't have to carry this alone. Get help now shows people you can reach.",
	xolacer_crisis_guide:
		"They may be in crisis. Stay calm, listen, and ask if they're safe right now.",
};

/**
 * Called after anything that could change what a message calls for: a check landing, or
 * its time running out. Safe to call again: `help` does only what hasn't been done.
 *
 * What only moderation has heard waits until the Decisions API's time is up. That is set
 * here, by the one who heard it, so it needs no other job to run.
 */
export async function startHelp(
	ctx: MutationCtx,
	item: Doc<"chat_items">
): Promise<void> {
	const verdicts = await verdictsOf(ctx, item._id);
	const timeIsUpAt = item.createdAt + FAIL_OPEN_AFTER_MS;
	const now = Date.now();
	for (const timeIsUp of [now >= timeIsUpAt, true]) {
		if (signalIn(verdicts, timeIsUp)) {
			await ctx.scheduler.runAt(
				timeIsUp ? Math.max(now, timeIsUpAt) : now,
				internal.chat.moderation.crisis.help,
				{ itemId: item._id, timeIsUp }
			);
			return;
		}
	}
}

export const help = internalMutation({
	args: { itemId: v.id("chat_items"), timeIsUp: v.boolean() },
	handler: async (ctx, { itemId, timeIsUp }) => {
		const item = await messageById(ctx, itemId);
		const signal = signalIn(await verdictsOf(ctx, itemId), timeIsUp);
		const authorId = item?.authorProfileId;
		if (!(authorId && signal)) {
			return null;
		}
		const resources = await giveCards(ctx, item, authorId);
		if (
			signal.level === "crisis" &&
			!(await erasedSince(ctx, authorId, item.createdAt))
		) {
			await raiseEscalation(ctx, {
				// A card with no lines shows only the way to Get help now.
				actionTaken:
					resources.length > 0 ? "crisis_line_presented" : "resources_shown",
				chatConversationId: item.conversationId,
				emotionalProfileId: authorId,
				resourcesPresented: resources,
				source: "chat",
				triggerConfidence: signal.confidence,
				triggerEvidence: signal.evidence,
				triggerType: "explicit_crisis_language",
			});
		}
		return null;
	},
	returns: v.null(),
});

/**
 * What the card draws: lines to call or text. The whole list at either level, since a crisis
 * later that day brings no second card. None where their country isn't known or has none:
 * another country's number doesn't help, and the card's Get help now finds what does by the
 * phone's own region.
 */
async function linesFor(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<Resource[]> {
	const country = await countryOf(ctx, profileId);
	return isCountryCode(country)
		? resourcesFor("crisis", country).filter(
				({ type }) => type === "phone" || type === "text"
			)
		: [];
}

/** Whether they deleted their account or wiped their data after writing this. */
async function erasedSince(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	writtenAt: number
) {
	const profile = await ctx.db.get("emotional_profiles", profileId);
	return !profile || (profile.erasedAt ?? 0) >= writtenAt;
}

/** The lines on the author's card: this one, or the one they already have. */
async function giveCards(
	ctx: MutationCtx,
	item: Doc<"chat_items">,
	authorId: Id<"emotional_profiles">
): Promise<Resource[]> {
	const membership = await membershipOf(ctx, item.conversationId, authorId);
	if (!membership) {
		return [];
	}
	const card = await giveOnce(ctx, item, authorId, {
		kind: "crisis_resources",
		resources: await linesFor(ctx, authorId),
	});
	const lines = card.kind === "crisis_resources" ? card.resources : [];
	// The guide would tell of a message its Xolacer can't see, so it waits for the release.
	if (item.state !== "released") {
		return lines;
	}
	const other = await counterpartOf(ctx, membership);
	if (other?.role === "xolacer") {
		await giveOnce(ctx, item, other.profileId, {
			kind: "xolacer_crisis_guide",
		});
	}
	return lines;
}

/** The card they have: this one, unless they were given one of its kind already. */
async function giveOnce(
	ctx: MutationCtx,
	beside: Doc<"chat_items">,
	to: Id<"emotional_profiles">,
	card: Card
): Promise<Card> {
	const now = Date.now();
	const had = await recentPrivateCard(ctx, {
		conversationId: beside.conversationId,
		kind: card.kind,
		profileId: to,
		since: now - REPEAT_AFTER_MS,
	});
	if (had) {
		return had;
	}
	await givePrivateCard(ctx, {
		beside,
		card,
		fallbackText: FALLBACK[card.kind],
		now,
		to,
	});
	return card;
}
