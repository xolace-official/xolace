import type { ActionCtx } from "../_generated/server";
import type { Opening } from "../sessions/opening";
import { classifierCache } from "./cached";
import type { ClassificationResult } from "./providers/anthropic";
import { isDeclined } from "./unread";

/**
 * The classifier's reading of an entry. A refusal is taken as a sign about their words, and an
 * opening isn't their words: so one refused under an opening is read once more without it. Only
 * a reading replaces the refusal: an outage on the second call must not cost them the help.
 */
export async function readEntry(
	ctx: ActionCtx,
	opening: Opening | undefined,
	promptUnder: (opening?: Opening) => { system: string; user: string }
): Promise<ClassificationResult> {
	const read = (shown?: Opening) => {
		const { system, user } = promptUnder(shown);
		return classifierCache.fetch(ctx, {
			systemPrompt: system,
			userPrompt: user,
		});
	};
	try {
		return await read(opening);
	} catch (error) {
		if (!(opening && isDeclined(error))) {
			throw error;
		}
		return await read().catch(() => {
			throw error;
		});
	}
}
