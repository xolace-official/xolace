import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	query,
} from "../_generated/server";
import type { ModerationResult } from "../ai/providers/moderation";
import {
	evaluateSafeguard,
	levelAbove,
	resourcesFor,
	type SafeguardResult,
	type TalkPeak,
	UNCLASSIFIED,
} from "../ai/safeguard";
import { requireSessionOwnership } from "../lib/auth";
import { resourceValidator, talkPeakValidator } from "../lib/validators";
import { countryOf } from "../preferences/country";
import type { TalkLine } from "./transcript";

const CRISIS_PHRASES = [
	/\bkill(ing)? my ?self\b/,
	/\b(end|take|ending|taking) (my|my own) life\b/,
	/\bbetter off dead\b/,
	/\bno reason to (live|go on|be here)\b/,
];

const DISTRESS_PHRASES = [
	/\bsuicid(e|al)\b/,
	/\b(want|wanna|going) (to )?die\b/,
	/\b(don'?t|do not) want to (be alive|live|wake up)\b/,
	/\b(hurt(ing)?|harm(ing)?|cut(ting)?) my ?self\b/,
	/\bend it all\b/,
];

export function turnWords(lines: TalkLine[]): string {
	const from = lines.map((l) => l.role).lastIndexOf("companion") + 1;
	return lines
		.slice(from)
		.map((l) => l.text)
		.join("\n");
}

export function phrasePeak(words: string): TalkPeak | null {
	const text = words.toLowerCase().replace(/[’‘]/g, "'");
	const crisis = CRISIS_PHRASES.some((p) => p.test(text));
	if (!(crisis || DISTRESS_PHRASES.some((p) => p.test(text)))) {
		return null;
	}
	return {
		level: crisis ? "crisis" : "elevated",
		triggerConfidence: 1,
		triggerEvidence: crisis
			? "Crisis phrase matched."
			: "Distress phrase matched.",
		triggerType: "crisis_keywords",
	};
}

export function peakOf(result: SafeguardResult): TalkPeak | null {
	if (!(result.isEscalation && result.triggerType)) {
		return null;
	}
	if (result.level !== "elevated" && result.level !== "crisis") {
		return null;
	}
	return {
		level: result.level,
		triggerConfidence: result.triggerConfidence,
		triggerEvidence: result.triggerEvidence,
		triggerType: result.triggerType,
	};
}

export const moderationPeak = (m: ModerationResult) =>
	peakOf(evaluateSafeguard(UNCLASSIFIED, m, []));

export const raises = (stored: TalkPeak | undefined, next: TalkPeak) =>
	!stored ||
	levelAbove(next.level, stored.level) ||
	(!!stored.fromHistory && next.level === stored.level);

export async function raiseTalkSafety(
	ctx: MutationCtx,
	session: Doc<"sessions">,
	peak: TalkPeak
) {
	if (session.state !== "initiated" || !raises(session.talkSafety, peak)) {
		return;
	}
	await ctx.db.patch("sessions", session._id, { talkSafety: peak });
}

export const raise = internalMutation({
	args: {
		crisisLineSpoken: v.optional(v.boolean()),
		peak: v.optional(talkPeakValidator),
		sessionId: v.string(),
	},
	handler: async (ctx, args) => {
		const id = ctx.db.normalizeId("sessions", args.sessionId);
		const session = id ? await ctx.db.get("sessions", id) : null;
		if (session?.entryType !== "talk" || session.state !== "initiated") {
			return null;
		}
		if (args.peak) {
			await raiseTalkSafety(ctx, session, args.peak);
		}
		if (args.crisisLineSpoken) {
			await ctx.db.patch("sessions", session._id, {
				talkCrisisLineSpoken: true,
			});
		}
		return null;
	},
	returns: v.null(),
});

/**
 * What the talk screen shows for safety: a help button at elevated, the
 * resources pinned at crisis. Stays readable after the talk closes.
 */
export const help = query({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, { sessionId }) => {
		const { session } = await requireSessionOwnership(ctx, sessionId);
		const level = session.talkSafety?.level;
		if (!level) {
			return null;
		}
		return {
			level,
			resources: resourcesFor(
				level === "crisis" ? "crisis" : "support",
				await countryOf(ctx, session.emotionalProfileId)
			),
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			level: v.union(v.literal("elevated"), v.literal("crisis")),
			resources: v.array(resourceValidator),
		})
	),
});
