import type { ActionCtx } from "../_generated/server";
import { within } from "../lib/deadline";
import type { Opening } from "../sessions/opening";
import { classifierCache } from "./cached";
import type { ClassificationResult } from "./providers/anthropic";
import type { ModerationResult } from "./providers/moderation";
import { type Evidence, isDeclined, onlyRefused } from "./unread";

/** For the whole second read, retries included: help may be waiting on it. */
export const REREAD_MS = 10_000;

/**
 * Neutral questions of ours: a refusal under one is never about the question.
 * The picked and kept ones are written in admin, so what keeps them neutral is the rule
 * staff see as they write (`openingQuestions/firstSet.ts`).
 */
const FIXED: ReadonlySet<Opening["source"]> = new Set([
	"default",
	"kept",
	"late",
	"picked",
]);

interface Prompt {
	system: string;
	user: string;
}

interface Entry {
	evidence: Evidence;
	moderation: Promise<ModerationResult>;
	opening: Opening | undefined;
	promptUnder: (opening?: Opening) => Prompt;
}

/** The classifier's reading of an entry, or its refusal or outage thrown. */
export const readEntry = (ctx: ActionCtx, entry: Entry) =>
	readWith(
		({ system, user }) =>
			classifierCache.fetch(ctx, { systemPrompt: system, userPrompt: user }),
		entry
	);

/**
 * `readEntry` with any classifier, so the mirror eval reads as the app does. A refusal is taken
 * as a sign about their words, and an opening isn't their words: so one refused under an opening
 * is read once more without it. Only when nothing else points to risk, since a reading skips the
 * crisis phrases and the self-harm flags. Anything but a reading in time leaves the refusal
 * standing, so they still get help.
 */
export async function readWith(
	classify: (prompt: Prompt) => Promise<ClassificationResult>,
	{ evidence, moderation, opening, promptUnder }: Entry
): Promise<ClassificationResult> {
	try {
		return await classify(promptUnder(opening));
	} catch (error) {
		const mayBeTheOpening =
			opening !== undefined &&
			!FIXED.has(opening.source) &&
			isDeclined(error) &&
			onlyRefused(evidence, await moderation);
		const reread = mayBeTheOpening
			? await within<ClassificationResult | null>(
					classify(promptUnder()).catch(() => null),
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
