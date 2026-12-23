import { noteLinkPromptDue } from "@/lib/pending-links/link-prompts";
import { keepLink, noteLinkOpened } from "@/lib/pending-links/pending-links";
import { GIFT_LINK } from "./gift-link-model";

// A gift's code between the link (or the referrer, or a typed code) and the
// claim sheet (#1027), kept by the shared pending links (`src/lib/pending-links`).

/**
 * A gift's claim sheet opens now, for a typed code: the newest code, so an
 * older kept code, the "Have a gift code?" prompt and a referrer read still
 * under way are dropped, and none opens after it.
 */
export const noteGiftOpened = () => noteLinkOpened(GIFT_LINK);

/** Keeps a typed code to claim once someone can; it replaces an older one. */
export const keepGiftCode = (code: string) =>
	keepLink(GIFT_LINK, code, "typed");

/** Onboarding is under way: ask "Have a gift code?" once it finishes. */
export const notePromptDue = () => noteLinkPromptDue(GIFT_LINK);
