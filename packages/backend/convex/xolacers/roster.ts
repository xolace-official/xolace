import { type Infer, type ObjectType, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { chatLive, readerOf } from "../chat/live";
import { sanctionOn } from "../chat/moderation/restrictions";
import { requireAuth } from "../lib/auth";
import {
	canRate,
	declineCooldownUntil,
	isAtOpenCap,
} from "../lib/conversationGating";
import { hasPremium } from "../lib/premium";
import { clientNow, queryNowArg, serverNow } from "../lib/queryClock";
import { specialtyValidator } from "../lib/specialties";
import { presentProfileIds } from "../presence";
import {
	askAnyoneValidator,
	askOf,
	askValidator,
	seekerSide,
	standingToAsk,
	xolacerSide,
} from "./askable";
import {
	chatEnabled,
	closedReasonValidator,
	countOpen,
	findRating,
	getXolacerProfileByProfileId,
	hasBoth,
	loadPairRows,
	MAX_OPEN_CONVERSATIONS,
	publicRating,
	statusValidator,
	xolacerAvailable,
	xolacerOpenTo,
} from "./read";

const cardFields = {
	atCapacity: v.boolean(),
	bio: v.string(),
	displayName: v.string(),
	photoUrl: v.optional(v.string()),
	/** In the app right now. The roster sorts on it; it never filters. */
	present: v.boolean(),
	rating: v.optional(v.number()),
	ratingCount: v.number(),
	specialties: v.array(specialtyValidator),
	xolacerProfileId: v.id("emotional_profiles"),
	xolacerSince: v.number(),
};
const directoryRowValidator = v.object(cardFields);
const askedCardValidator = v.object({ ...cardFields, ask: askValidator });

function cardOf(
	xolacer: Doc<"xolacer_profiles">,
	{
		isStopped = false,
		openCount,
		present,
	}: { isStopped?: boolean; openCount: number; present: boolean }
): Infer<typeof directoryRowValidator> {
	return {
		bio: xolacer.bio ?? "",
		displayName: xolacer.displayName ?? "",
		photoUrl: xolacer.photoUrl,
		specialties: xolacer.specialties ?? [],
		xolacerProfileId: xolacer.emotionalProfileId,
		...publicRating(xolacer),
		// One whom Xolace stopped looks full, or the two together would tell of it.
		atCapacity: isStopped || isAtOpenCap(openCount, MAX_OPEN_CONVERSATIONS),
		present,
		xolacerSince: xolacer.createdAt,
	};
}

const published = (ctx: QueryCtx) =>
	ctx.db
		.query("xolacer_profiles")
		.withIndex("by_complete_and_active", (q) =>
			q.eq("complete", true).eq("active", true)
		)
		.filter((q) => q.eq(q.field("moderationPausedAt"), undefined));

export const directoryValidator = v.array(directoryRowValidator);

/** The roster for builds on Stream, as they have always had it. */
export async function directoryCore(ctx: QueryCtx) {
	if (!chatEnabled()) {
		return [];
	}
	const { profile } = await requireAuth(ctx);

	const present = await presentProfileIds(ctx);

	const xolacers = await published(ctx).take(50);

	const rows: Infer<typeof directoryRowValidator>[] = [];
	for (const xolacer of xolacers) {
		if (xolacer.emotionalProfileId === profile._id) {
			continue;
		}
		if (!(await xolacerOpenTo(ctx, profile._id, xolacer.emotionalProfileId))) {
			continue;
		}
		const openCount = await countOpen(ctx, xolacer.emotionalProfileId);
		rows.push(
			cardOf(xolacer, {
				openCount,
				present: present.has(xolacer.emotionalProfileId),
			})
		);
	}
	return rows;
}

/** The most cards shown at once: each is read, and watched, for as long as the roster is open. */
const MOST_CARDS = 100;
const BANNED = { state: "banned" } as const;

/**
 * The Xolacers this seeker can find, and whether they can be asked (`askOf`). By the server's
 * clock: `now` only runs it again. Who isn't one any more, or shares a block with the seeker, is
 * left out before the most is counted.
 */
export const directory = query({
	args: { now: queryNowArg },
	handler: async (ctx) => {
		const caller = await readerOf(ctx);
		if (!caller) {
			return { askAnyone: BANNED, hasPlus: false, xolacers: [] };
		}
		const { profile } = caller;
		const now = serverNow();
		const seeker = await seekerSide(ctx, profile._id, now);
		const present = await presentProfileIds(ctx);
		const chats = new Map(
			(
				await ctx.db
					.query("xolacer_conversations")
					.withIndex("by_user_and_status", (q) =>
						q.eq("userProfileId", profile._id)
					)
					.collect()
			).map((chat) => [chat.xolacerProfileId, chat])
		);
		const xolacers: Infer<typeof askedCardValidator>[] = [];
		for await (const xolacer of chatEnabled() ? published(ctx) : []) {
			const id = xolacer.emotionalProfileId;
			if (id === profile._id || seeker.blocked.has(id)) {
				continue;
			}
			const them = await xolacerSide(ctx, xolacer, { now, profileId: id });
			if (!them.approved) {
				continue;
			}
			xolacers.push({
				...cardOf(xolacer, {
					isStopped: them.isStopped,
					openCount: them.openCount,
					present: present.has(id),
				}),
				ask: askOf(standingToAsk(seeker, them, chats.get(id) ?? null)),
			});
			if (xolacers.length === MOST_CARDS) {
				break;
			}
		}
		return {
			askAnyone: seeker.stopped,
			hasPlus: await hasPremium(ctx, profile),
			xolacers,
		};
	},
	returns: v.object({
		askAnyone: askAnyoneValidator,
		/** For what Plus could one day change about a limit. */
		hasPlus: v.boolean(),
		xolacers: v.array(askedCardValidator),
	}),
});

export const profileArgs = {
	now: queryNowArg,
	xolacerProfileId: v.id("emotional_profiles"),
};

const profileFields = {
	available: v.boolean(),
	bio: v.string(),
	/** May the viewer rate this xolacer right now. False on your own profile. */
	canRate: v.boolean(),
	conversation: v.union(
		v.null(),
		v.object({
			closedReason: closedReasonValidator,
			id: v.id("xolacer_conversations"),
			retryAvailableAt: v.optional(v.number()),
			status: statusValidator,
		})
	),
	displayName: v.string(),
	/** Viewing your own profile. */
	isSelf: v.boolean(),
	/** The score the viewer already gave, if any. */
	myRating: v.optional(v.number()),
	photoUrl: v.optional(v.string()),
	/** In the app right now. */
	present: v.boolean(),
	rating: v.optional(v.number()),
	ratingCount: v.number(),
	specialties: v.array(specialtyValidator),
	xolacerProfileId: v.id("emotional_profiles"),
	xolacerSince: v.number(),
};

export const profileValidator = v.union(v.null(), v.object(profileFields));

export async function profileCore(
	ctx: QueryCtx,
	args: ObjectType<typeof profileArgs>
) {
	if (!chatEnabled()) {
		return null;
	}
	const { profile } = await requireAuth(ctx);
	const xolacer = await xolacerOpenTo(ctx, profile._id, args.xolacerProfileId);
	if (!xolacer) {
		return null;
	}

	const openCount = await countOpen(ctx, args.xolacerProfileId);
	const chat = await ctx.db
		.query("xolacer_conversations")
		.withIndex("by_user_and_xolacer", (q) =>
			q
				.eq("userProfileId", profile._id)
				.eq("xolacerProfileId", args.xolacerProfileId)
		)
		.unique();
	const conversation = chat && hasBoth(chat) ? chat : null;
	const isSelf = profile._id === args.xolacerProfileId;
	const present =
		xolacer.active && !isSelf
			? (await presentProfileIds(ctx)).has(args.xolacerProfileId)
			: false;

	const myRating =
		!isSelf && conversation ? await findRating(ctx, conversation._id) : null;

	return {
		bio: xolacer.bio ?? "",
		displayName: xolacer.displayName ?? "",
		photoUrl: xolacer.photoUrl,
		specialties: xolacer.specialties ?? [],
		xolacerProfileId: args.xolacerProfileId,
		...publicRating(xolacer),
		available:
			xolacerAvailable(xolacer, openCount) &&
			// With Chat v1 off, builds on Stream are told what they always were.
			!(
				chatLive() &&
				(await sanctionOn(ctx, args.xolacerProfileId, serverNow()))
			),
		canRate: !isSelf && conversation ? canRate(conversation, "user") : false,
		conversation: conversation
			? {
					closedReason: conversation.closedReason,
					id: conversation._id,
					retryAvailableAt: declineCooldownUntil(
						conversation,
						clientNow(args.now)
					),
					status: conversation.status,
				}
			: null,
		isSelf,
		myRating: myRating?.rating,
		present,
		xolacerSince: xolacer.createdAt,
	};
}

/**
 * A Xolacer's page, and whether the viewer can ask them (`askOf`, by the server's clock). Null for
 * who can't be found: not set up, blocked, or no longer a Xolacer, unless the two are talking. It
 * never says which.
 */
export const profile = query({
	args: {
		now: queryNowArg,
		/** A string: it can come from a link, and a broken one finds nobody. */
		xolacerProfileId: v.string(),
	},
	handler: async (ctx, args) => {
		const caller = await readerOf(ctx);
		if (!caller) {
			return null;
		}
		const { profile: viewer } = caller;
		const id = ctx.db.normalizeId("emotional_profiles", args.xolacerProfileId);
		const page =
			id && (await profileCore(ctx, { now: args.now, xolacerProfileId: id }));
		if (!page || page.isSelf) {
			return page && { ...page, ask: null, conversationId: undefined };
		}
		const now = serverNow();
		const seeker = await seekerSide(ctx, viewer._id, now);
		const them = await xolacerSide(
			ctx,
			await getXolacerProfileByProfileId(ctx, id),
			{ now, profileId: id }
		);
		const { forward: chat } = await loadPairRows(ctx, viewer._id, id);
		const standing = standingToAsk(seeker, them, chat);
		if (
			seeker.blocked.has(id) ||
			!(them.approved || standing.state === "live")
		) {
			return null;
		}
		return {
			...page,
			ask: askOf(standing),
			conversationId: chat?.conversationId,
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			...profileFields,
			/** Null on their own page. */
			ask: v.union(v.null(), askValidator),
			/** The chat the two have, once a request was accepted. */
			conversationId: v.optional(v.id("chat_conversations")),
		})
	),
});
