import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { chatLive } from "../chat/live";
import { rankDelete } from "../lib/aggregates";
import { deleteConversationRow } from "../lib/conversationErasure";
import {
	deletePushDevice,
	profilePushDevices,
	pushNotifications,
} from "../lib/pushNotifications";
import { answerAsStopped } from "../xolacers/moves";
import { notifyConversation } from "../xolacers/notify";
import { countedIn } from "../xolacers/ratings";
import { queueClerkUserDeletion } from "./clerkUserDeletion";

export const BATCH_SIZE = 100;

type ProfileId = Id<"emotional_profiles">;

export type DrainStep = (
	ctx: MutationCtx,
	profileId: ProfileId
) => Promise<boolean>;

export const drainConversations: DrainStep = async (ctx, profileId) => {
	let deferred = false;
	const asUser = await ctx.db
		.query("xolacer_conversations")
		.withIndex("by_user_and_status", (q) => q.eq("userProfileId", profileId))
		.take(BATCH_SIZE);
	for (const conversation of asUser) {
		if (!(await deleteConversationRow(ctx, conversation._id))) {
			deferred = true;
		}
	}

	const asXolacer = await ctx.db
		.query("xolacer_conversations")
		.withIndex("by_xolacer_and_status", (q) =>
			q.eq("xolacerProfileId", profileId)
		)
		.take(BATCH_SIZE);
	for (const conversation of asXolacer) {
		if (!(await deleteConversationRow(ctx, conversation._id))) {
			deferred = true;
		} else if (conversation.status === "requested" && chatLive()) {
			// It would vanish from their screen without a word.
			await notifyConversation(
				ctx,
				answerAsStopped(conversation, Date.now()).push,
				undefined,
				conversation.userProfileId
			);
		}
	}

	return (
		deferred || asUser.length === BATCH_SIZE || asXolacer.length === BATCH_SIZE
	);
};

export const drainRatingsGiven: DrainStep = async (ctx, profileId) => {
	const ratings = await ctx.db
		.query("conversation_ratings")
		.withIndex("by_rater", (q) => q.eq("raterProfileId", profileId))
		.take(BATCH_SIZE);
	for (const rating of ratings) {
		const counted = countedIn(rating);
		const rated = await ctx.db
			.query("xolacer_profiles")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", rating.xolacerProfileId)
			)
			.unique();
		if (rated && counted !== null) {
			await ctx.db.patch("xolacer_profiles", rated._id, {
				ratingCount: Math.max(0, (rated.ratingCount ?? 0) - 1),
				ratingSum: Math.max(0, (rated.ratingSum ?? 0) - counted),
				updatedAt: Date.now(),
			});
		}
		await ctx.db.delete("conversation_ratings", rating._id);
	}
	return ratings.length === BATCH_SIZE;
};

export const drainRatingsReceived: DrainStep = async (ctx, profileId) => {
	const ratings = await ctx.db
		.query("conversation_ratings")
		.withIndex("by_xolacer", (q) => q.eq("xolacerProfileId", profileId))
		.take(BATCH_SIZE);
	for (const rating of ratings) {
		await ctx.db.delete("conversation_ratings", rating._id);
	}
	return ratings.length === BATCH_SIZE;
};

export const drainSemanticVersions: DrainStep = async (ctx, profileId) => {
	const versions = await ctx.db
		.query("semantic_profiles")
		.withIndex("by_profile_version", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(BATCH_SIZE);
	for (const version of versions) {
		await ctx.db.delete("semantic_profiles", version._id);
	}
	return versions.length === BATCH_SIZE;
};

export const drainPushDevices: DrainStep = async (ctx, profileId) => {
	const devices = await profilePushDevices(ctx, profileId);
	if (devices[0]) {
		await deletePushDevice(ctx, devices[0]._id);
	}
	return devices.length > 1;
};

export async function finalizePurge(
	ctx: MutationCtx,
	profileId: ProfileId,
	user: Doc<"users">
): Promise<void> {
	const preferences = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.unique();
	if (preferences) {
		await ctx.db.delete("preferences", preferences._id);
	}

	const intake = await ctx.db
		.query("intake_responses")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.unique();
	if (intake) {
		await ctx.db.delete("intake_responses", intake._id);
	}

	const declarations = await ctx.db
		.query("age_declarations")
		.withIndex("by_user_declared", (q) => q.eq("userId", user._id))
		.take(BATCH_SIZE);
	for (const declaration of declarations) {
		await ctx.db.delete("age_declarations", declaration._id);
	}

	await ctx.scheduler.runAfter(0, internal.followUps.purgeForProfile, {
		emotionalProfileId: profileId,
	});

	const xolacerProfile = await ctx.db
		.query("xolacer_profiles")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.unique();
	if (xolacerProfile) {
		await ctx.db.delete("xolacer_profiles", xolacerProfile._id);
		await ctx.scheduler.runAfter(0, internal.ai.xolacers.embed.indexXolacer, {
			emotionalProfileId: profileId,
		});
	}

	await ctx.scheduler.runAfter(0, internal.xolacerChat.purgeStreamUser, {
		profileId,
	});

	await pushNotifications.removeToken(ctx, { userId: profileId });

	// Must run before the row is gone — the aggregate needs the doc to locate
	// its key.
	await rankDelete(ctx, profileId);

	await ctx.db.delete("emotional_profiles", profileId);
	await ctx.db.delete("users", user._id);
	await queueClerkUserDeletion(ctx, user.tokenIdentifier);
}
