import type { Id } from "../../_generated/dataModel";
import { httpAction } from "../../_generated/server";
import { redirectFor, siteLink } from "../appLinks";

export const APP_LINK_PATH_PREFIX = "/telegram/open/";

const TARGETS = {
	app: "",
	plus: "upgrade?surface=telegram_cap",
	quotes: "quotes",
	support: "crisis-resources?from=telegram",
} as const;

export type AppLinkTarget = keyof typeof TARGETS;

const isTarget = (value: string): value is AppLinkTarget =>
	Object.hasOwn(TARGETS, value);

export function appLink(target: AppLinkTarget): string {
	return siteLink(APP_LINK_PATH_PREFIX, target);
}

const NEXT_STEP_PATH = "check-in/";
const CHECK_IN_PATH = "card/";
const KEPT_PATH = "kept/";
const ID = /^[A-Za-z0-9_-]{16,64}$/;

export function nextStepLink(cardId: Id<"follow_up_cards">): string {
	return siteLink(APP_LINK_PATH_PREFIX, `${NEXT_STEP_PATH}${cardId}`);
}

/** An event check-in's card, still to answer in the app's check-in. */
export function checkInLink(cardId: Id<"follow_up_cards">): string {
	return siteLink(APP_LINK_PATH_PREFIX, `${CHECK_IN_PATH}${cardId}`);
}

/** Reflect, with the question they kept, on a build that knows `kept`. */
export function keptQuestionLink(keptId: Id<"kept_questions">): string {
	return siteLink(APP_LINK_PATH_PREFIX, `${KEPT_PATH}${keptId}`);
}

/**
 * The app's check-in, answered (`answered=1`): a build that knows it shows
 * the next step for the answer given; one from before it reads the link as
 * the widget's, finds the card no longer waiting and lands on Today.
 */
const nextStepTarget = (cardId: string) =>
	`check-in?cardId=${cardId}&answered=1&from=telegram`;

function pathOf(target: string): string | null {
	if (target.startsWith(NEXT_STEP_PATH)) {
		const cardId = target.slice(NEXT_STEP_PATH.length);
		return ID.test(cardId) ? nextStepTarget(cardId) : null;
	}
	if (target.startsWith(CHECK_IN_PATH)) {
		const cardId = target.slice(CHECK_IN_PATH.length);
		return ID.test(cardId) ? `check-in?cardId=${cardId}&from=telegram` : null;
	}
	if (target.startsWith(KEPT_PATH)) {
		const keptId = target.slice(KEPT_PATH.length);
		return ID.test(keptId) ? `reflect?kept=${keptId}` : null;
	}
	return isTarget(target) ? TARGETS[target] : null;
}

export const openApp = httpAction(async (_ctx, request) =>
	redirectFor(request, APP_LINK_PATH_PREFIX, pathOf)
);
