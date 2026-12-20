import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { hasPremium } from "../lib/premium";
import { citesInReach, memoryAccess, memoryUnchanged } from "./gate";
import { signatureRows } from "./profileStore";

const SIGNATURE_MIN_SESSIONS = 2;
const SIGNATURES_PER_RUN = 3;
const SIGNATURE_MAX_CHARS = 320;

export const saveSignature = internalMutation({
	args: {
		citedSessionIds: v.array(v.string()),
		emotionalProfileId: v.id("emotional_profiles"),
		memoryGeneration: v.optional(v.number()),
		runAt: v.number(),
		text: v.string(),
	},
	handler: async (
		ctx,
		{
			citedSessionIds,
			emotionalProfileId: profileId,
			memoryGeneration,
			runAt,
			text,
		}
	) => {
		const profile = await ctx.db.get("emotional_profiles", profileId);
		if (!profile || profile.dataWipeInProgress === true) {
			return "Skipped (a data wipe is in progress).";
		}
		const access = await memoryAccess(ctx, profileId, "insights");
		if (
			!(
				access.personalMemory &&
				(await memoryUnchanged(ctx, profileId, memoryGeneration))
			)
		) {
			return "Not saved: personal memory was turned off or on during this run.";
		}
		if (!(await hasPremium(ctx, profile))) {
			return "Not saved: signatures are for Xolace Plus.";
		}
		const rows = await signatureRows(ctx, profileId);
		if (rows.some((r) => r.runAt > runAt)) {
			return "Not saved: a newer run has already finished.";
		}
		if (rows.filter((r) => r.runAt === runAt).length >= SIGNATURES_PER_RUN) {
			return `Not saved: ${SIGNATURES_PER_RUN} signatures is the most per run.`;
		}
		const words = text.trim();
		if (!words || words.length > SIGNATURE_MAX_CHARS) {
			return `Rejected, not saved: the text must be under ${SIGNATURE_MAX_CHARS} characters.`;
		}
		const sessions = [
			...new Set(
				citedSessionIds.flatMap(
					(id) => ctx.db.normalizeId("sessions", id) ?? []
				)
			),
		];
		if (
			sessions.length < SIGNATURE_MIN_SESSIONS ||
			sessions.length !== new Set(citedSessionIds).size ||
			!(await citesInReach(ctx, access, sessions))
		) {
			return `Rejected, not saved: cite at least ${SIGNATURE_MIN_SESSIONS} of their sessions, each one you were given.`;
		}
		await ctx.db.insert("signature_insights", {
			citedSessionIds: sessions,
			emotionalProfileId: profileId,
			runAt,
			text: words,
			writtenAt: Date.now(),
		});
		return "Saved.";
	},
	returns: v.string(),
});

export const endSignatureRun = internalMutation({
	args: { emotionalProfileId: v.id("emotional_profiles"), runAt: v.number() },
	handler: async (ctx, { emotionalProfileId, runAt }) => {
		const rows = await signatureRows(ctx, emotionalProfileId);
		const published = Math.max(runAt, ...rows.map((r) => r.runAt));
		for (const row of rows) {
			if (row.runAt < published) {
				await ctx.db.delete("signature_insights", row._id);
			}
		}
		return null;
	},
	returns: v.null(),
});
