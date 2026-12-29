import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	action,
	internalMutation,
	type MutationCtx,
	mutation,
} from "../_generated/server";
import { chatNotFound, requireChat } from "../chat/live";
import {
	type Filed,
	filedValidator,
	fileReport,
	saidArgs,
} from "../chat/reports";
import { ERROR_CODES } from "../lib/shared";
import { blockPair } from "./moves";
import { getXolacerProfileByProfileId } from "./read";
import { refusal } from "./standing";

/**
 * Reporting and blocking someone before there is a chat with them: who asks a Xolacer, and a Xolacer
 * on their page (`docs/plan/chat-v1.md` §5.4). Whoever had the request or the page open can do both,
 * whatever has become of it since, and is told nothing of that.
 */

type ProfileId = Id<"emotional_profiles">;

const requestArgs = { requestId: v.id("xolacer_conversations") };
const pageArgs = { xolacerProfileId: v.id("emotional_profiles") };
/** Who the phone did it as (`requireChat`). */
const clerkUserId = v.optional(v.string());

/** Who asked the caller for a chat, answered or not. */
async function askerOf(
	ctx: MutationCtx,
	requestId: Id<"xolacer_conversations">,
	xolacerProfileId: ProfileId
): Promise<ProfileId> {
	const row = await ctx.db.get("xolacer_conversations", requestId);
	if (row?.xolacerProfileId !== xolacerProfileId) {
		throw refusal(ERROR_CODES.chatRequestGone, "This request isn't there");
	}
	return row.userProfileId;
}

/** Someone else's page, on the roster or not. */
async function pageOf(
	ctx: MutationCtx,
	xolacerProfileId: ProfileId,
	callerId: ProfileId
): Promise<Doc<"xolacer_profiles">> {
	const page = await getXolacerProfileByProfileId(ctx, xolacerProfileId);
	if (!page?.complete || xolacerProfileId === callerId) {
		throw chatNotFound();
	}
	return page;
}

export const fileAsker = internalMutation({
	args: { ...saidArgs, ...requestArgs },
	handler: async (ctx, { requestId, ...said }) =>
		await fileReport(ctx, said, async (callerId) => ({
			other: {
				profileId: await askerOf(ctx, requestId, callerId),
				role: "seeker",
			},
		})),
	returns: filedValidator,
});

export const fileXolacer = internalMutation({
	args: { ...saidArgs, ...pageArgs },
	handler: async (ctx, { xolacerProfileId, ...said }) =>
		await fileReport(ctx, said, async (callerId) => {
			const page = await pageOf(ctx, xolacerProfileId, callerId);
			return {
				other: { profileId: xolacerProfileId, role: "xolacer" },
				page: {
					bio: page.bio ?? "",
					name: page.displayName ?? "",
					photoUrl: page.photoUrl,
					specialties: page.specialties ?? [],
				},
			};
		}),
	returns: filedValidator,
});

/** A Xolacer reports who asked them for a chat. Now or not at all, as `reportPerson` is. */
export const reportAsker = action({
	args: { ...saidArgs, ...requestArgs },
	handler: async (ctx, args): Promise<Filed> =>
		await ctx.runMutation(internal.xolacers.beforeChat.fileAsker, args),
	returns: filedValidator,
});

/** Reports a Xolacer from their page, which staff see as it is now. */
export const reportXolacer = action({
	args: { ...saidArgs, ...pageArgs },
	handler: async (ctx, args): Promise<Filed> =>
		await ctx.runMutation(internal.xolacers.beforeChat.fileXolacer, args),
	returns: filedValidator,
});

/** A Xolacer blocks who asked them for a chat, whose request gets a no (`blockPair`). */
export const blockAsker = mutation({
	args: { clerkUserId, ...requestArgs },
	handler: async (ctx, args) => {
		const { profile } = await requireChat(ctx, args.clerkUserId, {
			banned: true,
		});
		const blocked = await askerOf(ctx, args.requestId, profile._id);
		await blockPair(ctx, { blocked, blocker: profile._id, now: Date.now() });
		return null;
	},
	returns: v.null(),
});

/** Blocks a Xolacer from their page, whether or not the two ever had a chat. */
export const blockXolacer = mutation({
	args: { clerkUserId, ...pageArgs },
	handler: async (ctx, args) => {
		const { profile } = await requireChat(ctx, args.clerkUserId, {
			banned: true,
		});
		await pageOf(ctx, args.xolacerProfileId, profile._id);
		await blockPair(ctx, {
			blocked: args.xolacerProfileId,
			blocker: profile._id,
			now: Date.now(),
		});
		return null;
	},
	returns: v.null(),
});
