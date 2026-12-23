import { v } from "convex/values";
import { internal } from "../_generated/api";
import { type ActionCtx, action, internalMutation } from "../_generated/server";
import { checkPieceWords } from "../ai/pieces/check";
import type { TalkPeak } from "../ai/safeguard";
import { raiseWordsCrisis } from "../escalation/words";
import { requireAuth } from "../lib/auth";
import { rateLimiter } from "../lib/rateLimits";
import { KIT_LIMITS } from "../lib/shared";
import { talkPeakValidator } from "../lib/validators";
import { phrasePeak } from "../talk/safety";

/**
 * A kit's "for when…" line that reads as a crisis (#1239): the app opens the
 * care sheet, as making a piece does (#999), and nothing is drafted or saved
 * from it. From scratch, `ai.kits.draft` asks before it drafts; whichever way
 * they started, the app asks `check` before saving a line they wrote.
 */

/** Whether the full check may run: it's two model calls, so a day has a limit. */
export const begin = internalMutation({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const { ok } = await rateLimiter.limit(ctx, "kitCareCheck", {
			key: profile._id,
		});
		return ok;
	},
	returns: v.boolean(),
});

export const raise = internalMutation({
	args: { peak: v.optional(talkPeakValidator) },
	handler: async (ctx, { peak }) => {
		const { profile } = await requireAuth(ctx);
		await raiseWordsCrisis(ctx, profile._id, "kit", peak);
		return null;
	},
	returns: v.null(),
});

/** Crisis phrases alone: what's left past the limit, or with the check down. */
export function phraseCrisis(line: string): { peak: TalkPeak } | null {
	const peak = phrasePeak(line);
	return peak?.level === "crisis" ? { peak } : null;
}

async function crisisIn(
	ctx: ActionCtx,
	line: string
): Promise<{ peak?: TalkPeak } | null> {
	if (!(await ctx.runMutation(internal.kits.care.begin, {}))) {
		return phraseCrisis(line);
	}
	const read = await checkPieceWords([line]);
	if (read.kind === "crisis") {
		return read.peak ? { peak: read.peak } : {};
	}
	return read.kind === "unavailable" ? phraseCrisis(line) : null;
}

/** Whether the words read as a crisis; if so, it's raised for the team too. */
export async function readsAsCrisis(
	ctx: ActionCtx,
	words: string,
	/** How much of them anyone could have typed: the rest isn't read. */
	maxChars: number = KIT_LIMITS.forWhenMaxChars
): Promise<boolean> {
	const line = words.trim().slice(0, maxChars);
	const crisis = line ? await crisisIn(ctx, line) : null;
	if (crisis) {
		await ctx.runMutation(internal.kits.care.raise, crisis);
	}
	return crisis !== null;
}

export const check = action({
	args: { forWhen: v.string() },
	handler: async (ctx, { forWhen }): Promise<{ crisis: boolean }> => ({
		crisis: await readsAsCrisis(ctx, forWhen),
	}),
	returns: v.object({ crisis: v.boolean() }),
});
