import type { ActionCtx } from "../_generated/server";
import { within } from "../lib/deadline";
import type { Opening } from "../sessions/opening";
import { classifierCache } from "./cached";
import type { ClassificationResult } from "./providers/anthropic";
import type { ModerationResult } from "./providers/moderation";
import { type Evidence, isDeclined, onlyRefused } from "./unread";

/** For the whole second read, retries included: help may be waiting on it. */
export const REREAD_MS = 10_000;

/** Fixed, neutral questions of ours: a refusal under one is never about the question. */
const FIXED: ReadonlySet<Opening["source"]> = new Set(["default", "late"]);

/**
 * The classifier's reading of an entry. A refusal is taken as a sign about their words, and an
 * opening isn't their words: so one refused under an opening is read once more without it. Only
 * when nothing else points to risk, since a reading skips the crisis phrases and the self-harm
 * flags. Anything but a reading in time leaves the refusal standing, so they still get help.
 */
export async function readEntry(
	ctx: ActionCtx,
	{
		evidence,
		moderation,
		opening,
		promptUnder,
	}: {
		evidence: Evidence;
		moderation: Promise<ModerationResult>;
		opening: Opening | undefined;
		promptUnder: (opening?: Opening) => { system: string; user: string };
	}
): Promise<ClassificationResult> {
	const read = (shown?: Opening): Promise<ClassificationResult> => {
		const { system, user } = promptUnder(shown);
		return classifierCache.fetch(ctx, {
			systemPrompt: system,
			userPrompt: user,
		});
	};
	try {
		return await read(opening);
	} catch (error) {
		const mayBeTheOpening =
			opening !== undefined &&
			!FIXED.has(opening.source) &&
			isDeclined(error) &&
			onlyRefused(evidence, await moderation);
		const reread = mayBeTheOpening
			? await within<ClassificationResult | null>(
					read().catch(() => null),
					REREAD_MS,
					() => null
				)
			: null;
		if (!reread) {
			throw error;
		}
		return reread;
	}
}
