import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction, internalQuery } from "../_generated/server";
import { isPoolable } from "../lib/poolability";
import { isUnread } from "../lib/understandingVocab";
import schema from "../schema";

const sessionDoc = v.object({
	_creationTime: v.number(),
	_id: v.id("sessions"),
	...schema.tables.sessions.validator.fields,
});
const metadataDoc = v.object({
	_creationTime: v.number(),
	_id: v.id("emotional_metadata"),
	...schema.tables.emotional_metadata.validator.fields,
});

export const loadSessionForAnonymize = internalQuery({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args) => {
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session) {
			return null;
		}

		const metadata = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
			.unique();

		return { metadata, session };
	},
	returns: v.union(
		v.null(),
		v.object({ metadata: v.union(metadataDoc, v.null()), session: sessionDoc })
	),
});

export const anonymize = internalAction({
	args: {
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		const result = await ctx.runQuery(
			internal.jobs.reflectionAnonymizer.loadSessionForAnonymize,
			{ sessionId: args.sessionId }
		);
		if (!result) {
			return;
		}

		const { session, metadata } = result;
		if (!isPoolable(session)) {
			return;
		}
		if (!metadata || isUnread(metadata)) {
			return;
		}

		const displayText =
			(session as { distilledText?: string }).distilledText ??
			(session as { mirrorText?: string }).mirrorText;
		if (!displayText) {
			return;
		}

		await ctx.runMutation(internal.reflections.contribute, {
			contributorProfileId: session.emotionalProfileId,
			displayText,
			granularLabel: metadata.granularLabel,
			intensity: metadata.intensity,
			primaryEmotion: metadata.primaryEmotion,
			sessionId: args.sessionId,
			thematicTags: metadata.thematicTags,
		});
	},
	returns: v.null(),
});
