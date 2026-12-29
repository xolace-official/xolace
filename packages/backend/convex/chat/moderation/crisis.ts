import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../../_generated/server";
import { resourcesFor } from "../../ai/safeguard";
import { CHANNEL_DEDUPE_MS, raiseEscalation } from "../../escalation/events";
import { isCountryCode, type Resource } from "../../lib/crisisResources";
import type { EscalationAction } from "../../lib/shared";
import { accountDeleted } from "../../outreach/router";
import { countryOf } from "../../preferences/country";
import { type Checked, checkedBy } from "../core/checked";
import {
	counterpartOf,
	type Membership,
	membershipOf,
} from "../core/conversations";
import { hasCardBeside, recentPrivateCard } from "../core/privateCards";
import { givePrivateCard, lastItemFor } from "../core/timeline";
import type { Card } from "../validators";
import { FAIL_OPEN_AFTER_MS } from "./ask";
import { isBanned } from "./restrictions";
import { hearsSelfHarm, signalIn } from "./rules";
import { checkedFields } from "./validators";
import { CHECKS, verdictsOf } from "./verdicts";

/**
 * What follows when the check hears self-harm or a crisis (`docs/plan/chat-v1.md` §5.3).
 * It never decides whether the message is sent: it runs apart from that, so a failure here
 * costs no one their message.
 */

/** A card of a kind comes once in this time to one person in one chat, as an escalation does. */
const REPEAT_AFTER_MS = CHANNEL_DEDUPE_MS;

type HelpCard = Extract<
	Card,
	{ kind: "crisis_resources" | "xolacer_crisis_guide" }
>;

/** What a build that doesn't know the card shows, and reads out: so the button by both its names. */
const FALLBACK: Record<HelpCard["kind"], string> = {
	crisis_resources:
		"Help is here if you need it. If you're in danger, call your local emergency number. For other ways to reach someone, tap Get help now, the red lifebuoy at the top.",
	xolacer_crisis_guide:
		"They may need extra care right now. Listen, and ask if they're safe. If they're in danger, ask them to call their local emergency number. You don't have to carry this alone.",
};

/**
 * Called after anything that could change what a message calls for: a check landing, or
 * its time running out. Safe to call again: `help` does only what hasn't been done.
 *
 * The author's own card comes at once, whichever check heard it. What only moderation has
 * heard is told to others once the Decisions API's time is up, if it is told at all. That is
 * set here, by the one who heard it, so it needs no other job to run.
 */
export async function startHelp(
	ctx: MutationCtx,
	{ createdAt, key }: Pick<Checked, "createdAt" | "key">
): Promise<void> {
	const verdicts = await verdictsOf(ctx, key);
	if (!hearsSelfHarm(verdicts)) {
		return;
	}
	const { help: job } = internal.chat.moderation.crisis;
	const timeIsUpAt = createdAt + FAIL_OPEN_AFTER_MS;
	const timeIsUp = Date.now() >= timeIsUpAt;
	await ctx.scheduler.runAfter(0, job, { ...key, timeIsUp });
	if (!(timeIsUp || signalIn(verdicts, false)) && signalIn(verdicts, true)) {
		await ctx.scheduler.runAt(timeIsUpAt, job, { ...key, timeIsUp: true });
	}
}

export const help = internalMutation({
	args: { ...checkedFields, timeIsUp: v.boolean() },
	handler: async (ctx, { timeIsUp, ...key }) => {
		const checked = await checkedBy(ctx, key);
		const verdicts = await verdictsOf(ctx, key);
		const authorId = checked?.item.authorProfileId;
		if (!(authorId && hearsSelfHarm(verdicts))) {
			return null;
		}
		const signal = signalIn(verdicts, timeIsUp);
		const lines = await giveCards(ctx, checked, authorId, signal !== null);
		if (
			signal?.level === "crisis" &&
			!(await erasedSince(ctx, authorId, checked.createdAt))
		) {
			await raiseEscalation(ctx, {
				actionTaken: actionFor(lines),
				chatConversationId: checked.item.conversationId,
				emotionalProfileId: authorId,
				resourcesPresented: lines ?? [],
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

/** What staff are told was done. A card with no lines shows only the way to Get help now. */
function actionFor(lines: Resource[] | null): EscalationAction {
	if (!lines) {
		return "help_card_not_shown";
	}
	return lines.length > 0 ? "crisis_line_presented" : "resources_shown";
}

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
	// A deleted account's profile isn't marked as erased until the purge gets to it.
	if (await accountDeleted(ctx, profileId)) {
		return true;
	}
	const profile = await ctx.db.get("emotional_profiles", profileId);
	return !profile || (profile.erasedAt ?? 0) >= writtenAt;
}

/**
 * What their card goes under: the message it is about. An edit's can be far up the thread by now,
 * so that card goes under the newest they can see: never one they aren't told of, which the place
 * would give away.
 */
const besideFor = async (
	ctx: MutationCtx,
	who: Membership,
	{ item, key }: Pick<Checked, "item" | "key">
) => (key.editId && (await lastItemFor(ctx, who))) || item;

/**
 * The author's card, and the guide if they are the `inDanger` one: after an insult or a
 * question it would mislead their Xolacer. Returns the lines on the author's card: this
 * one, or the one they already have. Null with no card, once the chat isn't theirs to open: staff
 * then know to follow up with them.
 */
async function giveCards(
	ctx: MutationCtx,
	checked: Checked,
	authorId: Id<"emotional_profiles">,
	inDanger: boolean
): Promise<Resource[] | null> {
	const { conversationId } = checked.item;
	const membership = await membershipOf(ctx, conversationId, authorId);
	if (!membership || (await isBanned(ctx, authorId))) {
		return null;
	}
	const card = await giveOnce(ctx, checked, membership, {
		kind: "crisis_resources",
		resources: await linesFor(ctx, authorId),
	});
	const lines = card.kind === "crisis_resources" ? card.resources : [];
	// The guide would tell of words its Xolacer can't see, so it waits for the release.
	if (!inDanger || checked.state !== "released") {
		return lines;
	}
	const other = await counterpartOf(ctx, membership);
	const theirs =
		other?.role === "xolacer" &&
		(await membershipOf(ctx, conversationId, other.profileId));
	if (theirs) {
		await giveOnce(ctx, checked, theirs, { kind: "xolacer_crisis_guide" });
	}
	return lines;
}

/**
 * Whether its author was given their help card because of this message, once it is decided on:
 * `undefined` while that may still come. Where they had one already there is none for this. A
 * message is blocked by the first check that says so, which may be before the one that hears a crisis.
 */
export async function wasGivenHelp(
	ctx: QueryCtx,
	item: Doc<"chat_items">,
	now: number
): Promise<boolean | undefined> {
	const verdicts = await verdictsOf(ctx, { itemId: item._id });
	if (!hearsSelfHarm(verdicts)) {
		const found = new Set(verdicts.map(({ source }) => source));
		return item.state === "blocked" && !CHECKS.every((one) => found.has(one))
			? undefined
			: false;
	}
	const kind = "crisis_resources";
	if (await hasCardBeside(ctx, item, kind)) {
		return true;
	}
	const had =
		item.authorProfileId &&
		(await recentPrivateCard(ctx, {
			conversationId: item.conversationId,
			kind,
			profileId: item.authorProfileId,
			since: now - REPEAT_AFTER_MS,
		}));
	return had ? false : undefined;
}

/** The card they have: this one, unless they were given one of its kind already. */
async function giveOnce(
	ctx: MutationCtx,
	about: Checked,
	who: Membership,
	card: HelpCard
): Promise<Card> {
	const now = Date.now();
	const to = who.member.profileId;
	const had = await recentPrivateCard(ctx, {
		conversationId: who.conversation._id,
		kind: card.kind,
		profileId: to,
		since: now - REPEAT_AFTER_MS,
	});
	if (had) {
		return had;
	}
	await givePrivateCard(ctx, {
		beside: await besideFor(ctx, who, about),
		card,
		fallbackText: FALLBACK[card.kind],
		now,
		to,
	});
	return card;
}
