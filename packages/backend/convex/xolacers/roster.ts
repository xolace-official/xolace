import { type Infer, type ObjectType, v } from "convex/values";
import { type QueryCtx, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import {
	canRate,
	declineCooldownUntil,
	isAtOpenCap,
} from "../lib/conversationGating";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { specialtyValidator } from "../lib/specialties";
import { presentProfileIds } from "../presence";
import {
	chatEnabled,
	closedReasonValidator,
	countOpen,
	findRating,
	loadPairBlocked,
	MAX_OPEN_CONVERSATIONS,
	publicRating,
	statusValidator,
	xolacerAvailable,
	xolacerOpenTo,
} from "./read";

const directoryRowValidator = v.object({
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
});

export const directoryValidator = v.array(directoryRowValidator);

export async function directoryCore(ctx: QueryCtx) {
	if (!chatEnabled()) {
		return [];
	}
	const { profile } = await requireAuth(ctx);

	const present = await presentProfileIds(ctx);

	const xolacers = await ctx.db
		.query("xolacer_profiles")
		.withIndex("by_complete_and_active", (q) =>
			q.eq("complete", true).eq("active", true)
		)
		.take(50);

	const rows: Infer<typeof directoryRowValidator>[] = [];
	for (const xolacer of xolacers) {
		if (xolacer.emotionalProfileId === profile._id) {
			continue;
		}
		if (await loadPairBlocked(ctx, profile._id, xolacer.emotionalProfileId)) {
			continue;
		}
		const openCount = await countOpen(ctx, xolacer.emotionalProfileId);
		rows.push({
			bio: xolacer.bio ?? "",
			displayName: xolacer.displayName ?? "",
			photoUrl: xolacer.photoUrl,
			specialties: xolacer.specialties ?? [],
			xolacerProfileId: xolacer.emotionalProfileId,
			...publicRating(xolacer),
			atCapacity: isAtOpenCap(openCount, MAX_OPEN_CONVERSATIONS),
			present: present.has(xolacer.emotionalProfileId),
			xolacerSince: xolacer.createdAt,
		});
	}
	return rows;
}

export const directory = query({
	args: {},
	handler: directoryCore,
	returns: directoryValidator,
});

export const profileArgs = {
	now: queryNowArg,
	xolacerProfileId: v.id("emotional_profiles"),
};

export const profileValidator = v.union(
	v.null(),
	v.object({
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
	})
);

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
	const conversation = await ctx.db
		.query("xolacer_conversations")
		.withIndex("by_user_and_xolacer", (q) =>
			q
				.eq("userProfileId", profile._id)
				.eq("xolacerProfileId", args.xolacerProfileId)
		)
		.unique();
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
		available: xolacerAvailable(xolacer, openCount),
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

/** Public profile + my relationship to this xolacer (drives the CTA). */
export const profile = query({
	args: profileArgs,
	handler: profileCore,
	returns: profileValidator,
});
