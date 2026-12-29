import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { blockedWith } from "../chat/core/blocks";
import { sanctionOn } from "../chat/moderation/restrictions";
import { requestExpiresAt } from "../lib/conversationGating";
import {
	type AskStanding,
	askLimit,
	openOrWaiting,
	standingBetween,
} from "./ask";
import { blockedOnStreamWith, countOpen, isPaused } from "./read";
import { isXolacerNow } from "./standing";

type Chat = Doc<"xolacer_conversations">;
type ProfileId = Id<"emotional_profiles">;

/** What Xolace has against the seeker, or their own limit: it stops them asking anyone. */
type Stopped =
	| { state: "banned" }
	| { state: "restricted"; until: number }
	| Extract<AskStanding, { max: number }>;

/** What a seeker is to a Xolacer in Chat v1. A chat that rests can be asked for again. */
type Standing = Exclude<AskStanding, { state: "resting" }> | Stopped;

async function stopsAsking(
	ctx: QueryCtx,
	profileId: ProfileId,
	now: number
): Promise<Stopped | null> {
	const sanction = await sanctionOn(ctx, profileId, now);
	if (sanction) {
		return sanction.kind === "ban"
			? { state: "banned" }
			: { state: "restricted", until: sanction.until };
	}
	return await askLimit(ctx, profileId, now);
}

/** All of the rules that is the seeker's own, read once however many Xolacers there are. */
export async function seekerSide(
	ctx: QueryCtx,
	profileId: ProfileId,
	now: number
) {
	const blocked = new Set([
		...(await blockedOnStreamWith(ctx, profileId)),
		...(await blockedWith(ctx, profileId)),
	]);
	return { blocked, now, stopped: await stopsAsking(ctx, profileId, now) };
}

/** And all that is the Xolacer's. */
export async function xolacerSide(
	ctx: QueryCtx,
	xolacer: Doc<"xolacer_profiles"> | null,
	{ now, profileId }: { now: number; profileId: ProfileId }
) {
	return {
		approved: !isPaused(xolacer) && (await isXolacerNow(ctx, profileId)),
		/** They couldn't say yes. Seekers are told no more than that they take nobody new. */
		isStopped: (await sanctionOn(ctx, profileId, now)) !== null,
		openCount: await countOpen(ctx, profileId),
		profileId,
		xolacer,
	};
}

type SeekerSide = Awaited<ReturnType<typeof seekerSide>>;
type XolacerSide = Awaited<ReturnType<typeof xolacerSide>>;

/**
 * The rules for asking in Chat v1, in their order: `request` goes by it, and so does what the
 * roster says before the tap. Age is `request`'s alone.
 */
export function standingToAsk(
	{ blocked, now, stopped }: SeekerSide,
	{ approved, isStopped, openCount, profileId, xolacer }: XolacerSide,
	chat: Chat | null
): Standing {
	const live = openOrWaiting(chat, now);
	if (live) {
		return { chat: live, state: "live" };
	}
	if (stopped && !("max" in stopped)) {
		return stopped;
	}
	if (!approved || isStopped) {
		return { state: "not_taking" };
	}
	const standing = standingBetween(
		{ blocked: blocked.has(profileId), chat, openCount, xolacer },
		now
	);
	return standing.state === "can" || standing.state === "resting"
		? (stopped ?? { ...standing, state: "can" })
		: standing;
}

const stoppedStates = [
	v.literal("banned"),
	v.literal("pending_limit"),
	v.literal("restricted"),
	v.literal("seeker_limit"),
] as const;

/** What stops this seeker asking anyone: Xolace, or as many chats or requests as they can have. */
export const askAnyoneValidator = v.union(
	v.null(),
	v.object({
		max: v.optional(v.number()),
		state: v.union(...stoppedStates),
		/** When a restriction ends. */
		until: v.optional(v.number()),
	})
);

export const askValidator = v.object({
	max: v.optional(v.number()),
	/** When the request that waits lapses. */
	requestExpiresAt: v.optional(v.number()),
	state: v.union(
		...stoppedStates,
		/** They have an open chat. */
		v.literal("accepted"),
		v.literal("can"),
		/** The Xolacer said not now: `until` is when they can ask again. */
		v.literal("cooldown"),
		/** They can ask again: nobody answered the last one in time. */
		v.literal("expired"),
		v.literal("left"),
		v.literal("not_taking"),
		v.literal("requested")
	),
	until: v.optional(v.number()),
});

/** Said before the tap: what `request` would do. */
export function askOf(standing: Standing): Infer<typeof askValidator> {
	switch (standing.state) {
		case "blocked":
		case "not_taking":
			return { state: "not_taking" };
		case "can": {
			const { chat } = standing;
			const ranOut =
				chat?.closedReason === "expired" ||
				(chat?.status === "requested" && !chat.conversationId);
			return { state: ranOut ? "expired" : "can" };
		}
		case "live":
			return standing.chat.status === "open"
				? { state: "accepted" }
				: {
						requestExpiresAt: requestExpiresAt(standing.chat),
						state: "requested",
					};
		default:
			return standing;
	}
}
