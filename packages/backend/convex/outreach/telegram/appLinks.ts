import type { Id } from "../../_generated/dataModel";
import { httpAction } from "../../_generated/server";
import { redirectFor, siteLink } from "../appLinks";

/**
 * Links from Telegram into the app (#768), through the site's redirect
 * (`../appLinks`). Only the targets below exist, and one check-in's next
 * step (#1112).
 */

export const APP_LINK_PATH_PREFIX = "/telegram/open/";

const TARGETS = {
	/** The app, wherever it opens. */
	app: "",
	/** The Xolace+ paywall, from the reply cap's upsell (#771). */
	plus: "upgrade?surface=telegram_cap",
	/** Quotes, from the daily quote (B19). */
	quotes: "quotes",
	/** The crisis resources screen. */
	support: "crisis-resources?from=telegram",
} as const;

export type AppLinkTarget = keyof typeof TARGETS;

const isTarget = (value: string): value is AppLinkTarget =>
	Object.hasOwn(TARGETS, value);

/** The https URL a Telegram button opens for `target`. */
export function appLink(target: AppLinkTarget): string {
	return siteLink(APP_LINK_PATH_PREFIX, target);
}

/** A check-in's next step: `check-in/<card id>`, an id and nothing else. */
const NEXT_STEP_PATH = "check-in/";
const CARD_ID = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * The https URL that opens a check-in answered here on its next step in the
 * app (#1112): their tool, Talk it through. It carries the card's opaque id
 * only, never a word; the app reads the card as its signed-in owner, so the
 * id alone opens nothing for anyone else.
 *
 * After a not-good answer on a card that isn't careful, when
 * `memoryNextStep` (the same as `nextStep.get`) has a step, the reply's Open
 * Xolace becomes Something that might help, linking
 * `<CONVEX_SITE_URL>/telegram/open/check-in/<card id>`, which redirects to
 * `xolace://check-in?cardId=…&answered=1&from=telegram`. A good answer's
 * reply is unchanged. The app reads the card through
 * `followUps/waiting.getAnswered` (the caller's own, resolved, with the
 * answer they gave; a feeling answer on an anchored card, or a forgotten
 * anchor, reads as the mirror's) and opens on that answer's step.
 */
export function nextStepLink(cardId: Id<"follow_up_cards">): string {
	return siteLink(APP_LINK_PATH_PREFIX, `${NEXT_STEP_PATH}${cardId}`);
}

/**
 * The app's check-in, answered (`answered=1`): a build that knows it shows
 * the next step for the answer given; one from before it reads the link as
 * the widget's, finds the card no longer waiting and lands on Today.
 */
const nextStepTarget = (cardId: string) =>
	`check-in?cardId=${cardId}&answered=1&from=telegram`;

/** The app's path for a link's target, or null: not one of ours. */
function pathOf(target: string): string | null {
	if (target.startsWith(NEXT_STEP_PATH)) {
		const cardId = target.slice(NEXT_STEP_PATH.length);
		return CARD_ID.test(cardId) ? nextStepTarget(cardId) : null;
	}
	return isTarget(target) ? TARGETS[target] : null;
}

export const openApp = httpAction(async (_ctx, request) =>
	redirectFor(request, APP_LINK_PATH_PREFIX, pathOf)
);
