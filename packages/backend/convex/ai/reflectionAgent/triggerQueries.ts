import { v } from "convex/values";
import { internalQuery } from "../../_generated/server";
import { clientNow, queryNowArg } from "../../lib/queryClock";
import {
	forReader,
	gateUnderstandings,
	openMemory,
	readUnderstandings,
} from "../../memory/gate";
import type {
	LightPassContext,
	LightPassMetadataRow,
} from "../prompts/reflectionLight";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const RECENCY_WINDOW = 8;

function toMetadataRow(m: {
	primaryEmotion: string;
	granularLabel?: string;
	intensity: number;
	thematicTags: string[];
	userLanguageTags: string[];
	temporalContext?: string;
	createdAt: number;
}): LightPassMetadataRow {
	return {
		createdAt: m.createdAt,
		granularLabel: m.granularLabel,
		intensity: m.intensity,
		primaryEmotion: m.primaryEmotion,
		temporalContext: m.temporalContext,
		thematicTags: m.thematicTags,
		userLanguageTags: m.userLanguageTags,
	};
}

export const getLightPassContext = internalQuery({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		now: queryNowArg,
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args): Promise<LightPassContext> => {
		const memory = await openMemory(
			ctx,
			args.emotionalProfileId,
			"memoryProfileWriter",
			clientNow(args.now)
		);
		const justMeta = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
			.unique();
		const [just] = justMeta
			? forReader(
					memory.access,
					await gateUnderstandings(ctx, memory.access, [justMeta])
				)
			: [];

		const recent = await readUnderstandings(ctx, memory.access, RECENCY_WINDOW);

		return {
			currentProfile: memory.profile,
			justCompleted: just ? toMetadataRow(just) : null,
			recentMetadata: recent
				.filter((m) => m.sessionId !== args.sessionId)
				.map(toMetadataRow),
		};
	},
});

export const getConsolidationGate = internalQuery({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		now: queryNowArg,
	},
	handler: async (ctx, args): Promise<{ due: boolean }> => {
		const profile = await ctx.db.get(
			"emotional_profiles",
			args.emotionalProfileId
		);
		if (!profile) {
			return { due: false };
		}

		const anchor =
			profile.lastConsolidationAt ??
			profile.firstSessionAt ??
			profile.createdAt;

		const completed = await ctx.db
			.query("sessions")
			.withIndex("by_profile_state", (q) =>
				q
					.eq("emotionalProfileId", args.emotionalProfileId)
					.eq("state", "completed")
			)
			.order("desc")
			.take(6);

		const count = completed.filter((s) => s.createdAt > anchor).length;
		const due =
			count >= 5 ||
			(clientNow(args.now) - anchor >= SEVEN_DAYS_MS && count >= 1);
		return { due };
	},
});
