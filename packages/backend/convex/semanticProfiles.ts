import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { memoryUnchanged } from "./memory/gate";
import { memoryProfileRow, setProfileCalibration } from "./memory/profileStore";

export function renderSemanticProfile(
	profile: Doc<"semantic_profiles">
): string | null {
	const sections = [
		profile.recurringThemes && `Recurring themes: ${profile.recurringThemes}`,
		profile.emotionalSignatures &&
			`Emotional signatures: ${profile.emotionalSignatures}`,
		profile.calibration && `What lands: ${profile.calibration}`,
		profile.trajectory && `Recent trajectory: ${profile.trajectory}`,
	].filter((s): s is string => !!s);
	return sections.length > 0 ? sections.join("\n") : null;
}

export const createVersion = internalMutation({
	args: {
		calibration: v.optional(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		emotionalSignatures: v.optional(v.string()),
		memoryGeneration: v.optional(v.number()),
		recurringThemes: v.optional(v.string()),
		trajectory: v.optional(v.string()),
		writerVersion: v.string(),
	},
	handler: async (ctx, args): Promise<Id<"semantic_profiles"> | null> =>
		await createVersionInternal(ctx, args),
});

async function writeRefused(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	memoryGeneration: number | undefined
): Promise<boolean> {
	return (
		profile.dataWipeInProgress === true ||
		!(await memoryUnchanged(ctx, profile._id, memoryGeneration))
	);
}

async function createVersionInternal(
	ctx: MutationCtx,
	args: {
		emotionalProfileId: Id<"emotional_profiles">;
		recurringThemes?: string;
		emotionalSignatures?: string;
		calibration?: string;
		trajectory?: string;
		writerVersion: string;
		memoryGeneration?: number;
	}
): Promise<Id<"semantic_profiles"> | null> {
	const profile = await ctx.db.get(
		"emotional_profiles",
		args.emotionalProfileId
	);
	if (!profile) {
		throw new Error("Profile not found");
	}

	if (await writeRefused(ctx, profile, args.memoryGeneration)) {
		return null;
	}

	const current = profile.currentSemanticProfileId
		? await ctx.db.get("semantic_profiles", profile.currentSemanticProfileId)
		: null;

	const newId = await ctx.db.insert("semantic_profiles", {
		calibration: args.calibration ?? current?.calibration,
		createdAt: Date.now(),
		emotionalProfileId: args.emotionalProfileId,
		emotionalSignatures:
			args.emotionalSignatures ?? current?.emotionalSignatures,
		recurringThemes: args.recurringThemes ?? current?.recurringThemes,
		trajectory: args.trajectory ?? current?.trajectory,
		version: (current?.version ?? 0) + 1,
		writerVersion: args.writerVersion,
	});

	await ctx.db.patch("emotional_profiles", args.emotionalProfileId, {
		currentSemanticProfileId: newId,
		updatedAt: Date.now(),
	});

	return newId;
}

export const updateTrajectory = internalMutation({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		memoryGeneration: v.optional(v.number()),
		trajectory: v.string(),
		writerVersion: v.string(),
	},
	handler: async (ctx, args): Promise<Id<"semantic_profiles"> | null> => {
		const profile = await ctx.db.get(
			"emotional_profiles",
			args.emotionalProfileId
		);
		if (!profile) {
			throw new Error("Profile not found");
		}
		if (await writeRefused(ctx, profile, args.memoryGeneration)) {
			return null;
		}

		if (!profile.currentSemanticProfileId) {
			return await createVersionInternal(ctx, {
				emotionalProfileId: args.emotionalProfileId,
				memoryGeneration: args.memoryGeneration,
				trajectory: args.trajectory,
				writerVersion: args.writerVersion,
			});
		}

		await ctx.db.patch("semantic_profiles", profile.currentSemanticProfileId, {
			trajectory: args.trajectory,
			updatedAt: Date.now(),
		});
		await ctx.db.patch("emotional_profiles", args.emotionalProfileId, {
			updatedAt: Date.now(),
		});
		return profile.currentSemanticProfileId;
	},
});

export async function writeCalibrationInternal(
	ctx: MutationCtx,
	args: {
		emotionalProfileId: Id<"emotional_profiles">;
		calibration: string;
		writerVersion: string;
	}
): Promise<Id<"semantic_profiles"> | null> {
	const profile = await ctx.db.get(
		"emotional_profiles",
		args.emotionalProfileId
	);
	if (!profile) {
		throw new Error("Profile not found");
	}
	if (await writeRefused(ctx, profile, undefined)) {
		return null;
	}

	await setProfileCalibration(ctx, args.emotionalProfileId, args.calibration);

	if (!profile.currentSemanticProfileId) {
		if (await memoryProfileRow(ctx, args.emotionalProfileId)) {
			return null;
		}
		return await createVersionInternal(ctx, {
			calibration: args.calibration,
			emotionalProfileId: args.emotionalProfileId,
			writerVersion: args.writerVersion,
		});
	}

	await ctx.db.patch("semantic_profiles", profile.currentSemanticProfileId, {
		calibration: args.calibration,
		updatedAt: Date.now(),
	});
	await ctx.db.patch("emotional_profiles", args.emotionalProfileId, {
		updatedAt: Date.now(),
	});
	return profile.currentSemanticProfileId;
}

export const revertToVersion = internalMutation({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		version: v.number(),
	},
	handler: async (ctx, args) => {
		const target = await ctx.db
			.query("semantic_profiles")
			.withIndex("by_profile_version", (q) =>
				q
					.eq("emotionalProfileId", args.emotionalProfileId)
					.eq("version", args.version)
			)
			.unique();
		if (!target) {
			throw new Error("Version not found");
		}

		await ctx.db.patch("emotional_profiles", args.emotionalProfileId, {
			currentSemanticProfileId: target._id,
			updatedAt: Date.now(),
		});
		return null;
	},
});
