import { type Infer, type ObjectType, v } from "convex/values";
import { CHAT_REPORT_REASONS } from "../../lib/shared";
import { type BlockReason, blockReasonValidator } from "../validators";

/** The three run on a message before it is delivered. */
export const checkValidator = v.union(
	v.literal("regex"),
	v.literal("moderation"),
	v.literal("decisions")
);

/** What a row in `moderation_verdicts` came from. */
export const verdictSourceValidator = v.union(
	checkValidator,
	/**
	 * Nothing had decided in time, so the message was let through, or blocked if it may hold
	 * a contact detail that nothing had cleared.
	 */
	v.literal("fallback"),
	/** The message was still waiting a minute on, so the cron decided it by the same rule. */
	v.literal("backstop")
);

/** Which words a check is of (`core/checked.ts`): a message's own, or an edit's. */
export const checkedFields = {
	editId: v.optional(v.id("chat_edits")),
	itemId: v.id("chat_items"),
};

/** What one check found, which its verdict keeps. Never the message's words. */
export const findingsFields = {
	/** What it found: a reason to block, or a self-harm signal, which never is one. */
	categories: v.array(v.string()),
	/** It didn't answer everything about the whole message, so it can't clear it. */
	failed: v.optional(v.boolean()),
	modelVersion: v.optional(v.string()),
	scores: v.record(v.string(), v.number()),
};
export type Findings = ObjectType<typeof findingsFields> & {
	/** Why it blocks the message, if it does. */
	reason?: BlockReason;
};

export const memberReasonValidator = v.union(
	...CHAT_REPORT_REASONS.map((reason) => v.literal(reason))
);
/** A person's reason, or what the check heard. */
export const reportReasonValidator = v.union(
	...memberReasonValidator.members,
	...blockReasonValidator.members
);
/** What staff decided on a report (`closing.ts`). All but `dismiss` uphold it. */
export const reportActionValidator = v.union(
	v.literal("hide"),
	v.literal("dismiss"),
	/** It is right, and nothing more is done about it. */
	v.literal("uphold"),
	v.literal("warn"),
	v.literal("restrict"),
	v.literal("ban")
);
export type ReportAction = Infer<typeof reportActionValidator>;

export const restrictionLengthValidator = v.union(
	v.literal("day"),
	v.literal("week"),
	v.literal("month")
);
