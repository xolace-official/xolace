import { dropWords, wordsFor } from "@/lib/kept-words";
import type { ConcernSubject, FeedbackKind } from "./feedback-model";

/** What a feedback sheet that closed held, for the next time it opens (`kept-words.ts`). */
export interface FeedbackDraft {
	/** The chat a concern was written about: it can come back in another, or on their page. */
	readonly conversationId: ConcernSubject["conversationId"];
	/** Where it was written: it can come back over another screen. */
	readonly from: string | undefined;
	readonly kind: FeedbackKind;
	readonly mayContact: boolean;
	readonly text: string;
}

/**
 * After a send: lets go of this sheet's draft if it holds the words just
 * sent (a sheet swiped shut while sending), so they aren't offered again.
 * A newer draft with other words stays.
 */
export const dropSentDraft = (
	key: string | undefined,
	sentText: string
): void => {
	if (key && wordsFor<FeedbackDraft>(key)?.text.trim() === sentText) {
		dropWords(key);
	}
};
