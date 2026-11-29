import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import {
	WIDGET_PALETTE,
	type WidgetPayload,
	widgetLink,
} from "@/lib/widgets/payload";
import { WIDGET_COPY as C } from "./copy";

/**
 * What the widget says and offers at one moment: the headline, in the
 * priority order (#950), and its quick action. When it says it is
 * `widget-model.ts`'s to work out.
 */

/** Everything a widget may show for the signed-in user, already filtered by ADR 0005. */
export type WidgetSnapshot = FunctionReturnType<
	typeof api.widgets.snapshot.get
>;
export type Streak = WidgetSnapshot["streak"];

const VENT = widgetLink("voice-vent");
/** The standalone sit Today offers, about a minute long. */
const SIT = widgetLink("sit-with-this");
/**
 * The badges list, not the badge's sheet: the unlock moment plays an unseen
 * badge there and marks it seen. The sheet leaves it unseen, so the widget
 * kept saying it, and the moment still played over the sheet.
 */
const BADGES = widgetLink("achievements");

/** A streak going that today hasn't kept yet. */
export const streakAtRisk = (streak: Streak) =>
	streak.current > 0 && !streak.showedUpToday;

type Headline = Pick<WidgetPayload, "headline" | "headlineShort" | "detail">;

/** One headline with its quick action; a tap anywhere goes where the action does. */
function payload(
	kind: WidgetPayload["kind"],
	headline: Headline,
	actionLabel: string,
	actionUrl: string
): WidgetPayload {
	return {
		...headline,
		actionLabel,
		actionUrl,
		kind,
		palette: WIDGET_PALETTE,
		url: actionUrl,
	};
}

/**
 * What the widget says and offers. The priority order (#950): a waiting
 * follow-up, an unopened letter, a streak not kept yet after 18:00, a new
 * badge, then a showing-up fact.
 */
export function payloadFor(
	snapshot: WidgetSnapshot,
	evening: boolean
): WidgetPayload {
	const { achievement, followUp, letter, streak } = snapshot;
	if (followUp) {
		const headline = {
			detail: C.followUp.detail,
			// The card's own words only when the server sent them (ADR 0005).
			headline: followUp.cardText ?? C.followUp.waiting,
			headlineShort: C.followUp.waiting,
		};
		const checkIn = widgetLink("check-in", { cardId: followUp.cardId });
		return payload("follow-up", headline, C.followUp.action, checkIn);
	}
	if (letter) {
		const headline = {
			detail: C.letter.detail,
			headline: C.letter.headline,
			headlineShort: C.letter.short,
		};
		const read = widgetLink(`letters/read/${letter.letterId}`);
		return payload("letter", headline, C.letter.action, read);
	}
	if (evening && streakAtRisk(streak)) {
		const headline = {
			detail: C.streakAtRisk.detail(streak.current),
			headline: C.streakAtRisk.headline,
			headlineShort: C.streakAtRisk.short,
		};
		return payload("streak-at-risk", headline, C.streakAtRisk.action, SIT);
	}
	if (achievement) {
		const headline = {
			detail: C.achievement.detail,
			headline: achievement.title,
			headlineShort: C.achievement.short,
		};
		return payload("achievement", headline, C.achievement.action, BADGES);
	}
	return payload("fact", factHeadline(streak), C.vent, VENT);
}

/**
 * With nothing waiting, a showing-up fact. Its quiet line says only that
 * today counts; before then it stays empty (the 18:00 headline speaks up).
 */
function factHeadline(streak: Streak): Headline {
	const detail = streak.showedUpToday ? C.detail.showedUp : "";
	if (streak.current > 0) {
		const day = C.streak(streak.current);
		return { detail, headline: day, headlineShort: day };
	}
	if (streak.daysShowedUp > 0) {
		return {
			detail,
			headline: C.daysShowedUp(streak.daysShowedUp),
			headlineShort: C.daysShowedUpShort(streak.daysShowedUp),
		};
	}
	return {
		detail,
		headline: C.firstDay.headline,
		headlineShort: C.firstDay.short,
	};
}
