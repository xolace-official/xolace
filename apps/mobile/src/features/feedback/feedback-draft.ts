import type { FeedbackKind } from "./feedback-model";

export interface FeedbackDraft {
	readonly kind: FeedbackKind;
	readonly mayContact: boolean;
	readonly text: string;
}

// Words an Android sheet lost to a swipe down or a tap outside, which the
// discard check can't stop there (#1067). One per sheet, so closing one sheet
// never replaces another's. In memory only: they come back the next time the
// same sheet opens for the same account, and never outlive the app.
const held = new Map<string, FeedbackDraft>();

const accountOf = (key: string) => key.slice(0, key.indexOf("|"));

/** Which sheet a draft belongs to: whose it is, where it was opened, and about whom. */
export const draftKey = (
	account: string | null | undefined,
	from: string | undefined,
	subjectProfileId: string | undefined
): string => `${account ?? ""}|${from ?? ""}|${subjectProfileId ?? ""}`;

export const holdDraft = (key: string, draft: FeedbackDraft): void => {
	held.set(key, draft);
};

/** The draft this sheet left, if any. Pure, so a state initializer can read it. */
export const draftFor = (key: string): FeedbackDraft | null =>
	held.get(key) ?? null;

/** Once a sheet has its words back, they're its own again. */
export const dropDraft = (key: string): void => {
	held.delete(key);
};

/**
 * After a send: lets go of this sheet's draft if it holds the words just
 * sent (a sheet swiped shut while sending), so they aren't offered again.
 * A newer draft with other words stays.
 */
export const dropSentDraft = (key: string, sentText: string): void => {
	if (held.get(key)?.text.trim() === sentText) {
		held.delete(key);
	}
};

/**
 * A sheet opening for an account forgets every other account's drafts, so
 * words left before a sign-out don't wait in memory for the next person.
 */
export const forgetOtherAccounts = (key: string): void => {
	const account = accountOf(key);
	for (const other of held.keys()) {
		if (accountOf(other) !== account) {
			held.delete(other);
		}
	}
};

/** Signing out forgets every draft, so even the same account signing back in starts afresh. */
export const dropAllDrafts = (): void => {
	held.clear();
};
