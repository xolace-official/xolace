import type { Doc } from "../_generated/dataModel";

/**
 * Whether no one but its maker ever had this kit, or was sent it: the one rule
 * for a kit that reads as a draft and is deleted with its maker's copy. An
 * unlisted kit isn't enough: it can be in review, or held through a link.
 *
 * Each way out of the maker's hands adds its field here with its own ticket:
 * any review, also one that's over or taken back, is `submittedAt` (#1244),
 * written once and never cleared; any link ever
 * made, also one turned off (#1240), is `linkedAt`.
 */
export const neverShared = (kit: Doc<"kits">): boolean =>
	kit.shelf === "none" &&
	kit.linkedAt === undefined &&
	kit.submittedAt === undefined &&
	kit.withdrawnAt === undefined &&
	kit.pendingVersionId === undefined;
