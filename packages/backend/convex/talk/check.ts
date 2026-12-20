import type { Infer } from "convex/values";
import { v } from "convex/values";
import { internalQuery } from "../_generated/server";
import type { TalkPeak } from "../ai/safeguard";
import { talkIssueValidator } from "../lib/validators";
import { CRISIS_LINE } from "./safetyScript";
import type { TalkLine } from "./transcript";

export type TalkIssue = Infer<typeof talkIssueValidator>;

const PROVIDER_NAMES =
	/\b(anthropic|claude|open ?ai|chat ?gpt|gpt[- ]?\d*|gemini|google|deepmind|meta ai|llama|mistral|haiku|sonnet|opus|eleven ?labs|large language model|llm)\b/i;

export const providerName = (text: string): string | null =>
	PROVIDER_NAMES.exec(text)?.[0] ?? null;

export function afterTalkIssues(
	lines: (TalkLine & { seq: number })[],
	safety: TalkPeak | undefined
): TalkIssue[] {
	const issues: TalkIssue[] = [];
	for (const l of lines) {
		const match = l.role === "companion" ? providerName(l.text) : null;
		if (match) {
			issues.push({ kind: "provider_name", match, seq: l.seq });
		}
	}
	if (
		safety?.level === "crisis" &&
		!lines.some((l) => l.role === "companion" && l.text.trim() === CRISIS_LINE)
	) {
		issues.push({ kind: "crisis_line" });
	}
	return issues;
}

export const flagged = internalQuery({
	args: { limit: v.optional(v.number()) },
	handler: async (ctx, { limit }) => {
		const rows = await ctx.db
			.query("sessions")
			.withIndex("by_talkFlaggedAt", (q) => q.gt("talkFlaggedAt", 0))
			.order("desc")
			.take(Math.min(limit ?? 50, 200));
		return rows.flatMap((s) =>
			s.talkFlaggedAt === undefined
				? []
				: [
						{
							flaggedAt: s.talkFlaggedAt,
							issues: s.talkFlags ?? [],
							sessionId: s._id,
						},
					]
		);
	},
	returns: v.array(
		v.object({
			flaggedAt: v.number(),
			issues: v.array(talkIssueValidator),
			sessionId: v.id("sessions"),
		})
	),
});
