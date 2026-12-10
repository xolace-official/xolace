import type { FeedbackKind } from "./feedback-model";

export type FeedbackDraft = {
	readonly kind: FeedbackKind;
	readonly mayContact: boolean;
	readonly text: string;
};

// Words an Android sheet lost to a swipe down or a tap outside, which the
// discard check can't stop there (#1067). In memory only: they come back the
// next time the same sheet opens, and never outlive the app.
let held: { readonly key: string; readonly draft: FeedbackDraft } | null = null;

/** Which sheet a draft belongs to: where it was opened, and about whom. */
export const draftKey = (
	from: string | undefined,
	subjectProfileId: string | undefined
): string => `${from ?? ""}|${subjectProfileId ?? ""}`;

export const holdDraft = (key: string, draft: FeedbackDraft): void => {
	held = { draft, key };
};

/** The draft this sheet left, if any. Pure, so a state initializer can read it. */
export const draftFor = (key: string): FeedbackDraft | null =>
	held?.key === key ? held.draft : null;

/** Once a sheet has its words back, they're its own again. */
export const dropDraft = (key: string): void => {
	if (held?.key === key) {
		held = null;
	}
};
