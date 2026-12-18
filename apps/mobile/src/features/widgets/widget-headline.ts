import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import {
	WIDGET_PALETTE,
	type WidgetAction,
	type WidgetPayload,
	widgetLink,
} from "@/lib/widgets/payload";
import { WIDGET_COPY as C } from "./copy";
import { pinnedViews, quickActions } from "./widget-pinned";
import { weekView } from "./widget-week";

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

type Headline = Pick<
	WidgetPayload,
	"eyebrow" | "headline" | "headlineShort" | "lockHeadline" | "detail"
>;
/** What the lock screen shows whatever the headline: the showing-up fact. */
type LockFacts = Pick<
	WidgetPayload,
	"lockCount" | "lockCountLabel" | "lockInline" | "lockTitle" | "lockCountKind"
>;
/** Xolace's headline and quick action, before what a pinned widget shows. */
type XolaceChoice = Omit<
	WidgetPayload,
	"pinned" | "quickActions" | "week" | "streak" | "artDirectory" | "todayCounts"
>;

function payload(
	kind: WidgetPayload["kind"],
	headline: Headline,
	lockFacts: LockFacts,
	action: WidgetAction
): XolaceChoice {
	return {
		...headline,
		...lockFacts,
		actionLabel: action.label,
		actionUrl: action.url,
		kind,
		palette: WIDGET_PALETTE,
		url: action.url,
	};
}

/**
 * What the widget says and offers: Xolace's headline, what a widget pinned
 * to each thing shows instead (#956, `widget-pinned.ts`), and the large
 * widget's week (#957, `widget-week.ts`).
 */
export function payloadFor(
	snapshot: WidgetSnapshot,
	evening: boolean
): WidgetPayload {
	const { current } = snapshot.streak;
	return {
		...chosenFor(snapshot, evening),
		// The app copies the art and names its folder when it writes the widget.
		artDirectory: "",
		pinned: pinnedViews(snapshot),
		quickActions: quickActions(snapshot),
		streak: current > 0 ? String(current) : "",
		todayCounts: snapshot.streak.showedUpToday,
		week: weekView(snapshot),
	};
}

/**
 * The headline Xolace chooses, in the priority order (#950): a waiting
 * follow-up, an unopened letter, a streak not kept yet after 18:00, a new
 * badge, then a showing-up fact. The lock screen's circle and inline line
 * carry the showing-up fact whichever headline leads.
 */
function chosenFor(snapshot: WidgetSnapshot, evening: boolean): XolaceChoice {
	const { achievement, followUp, letter, streak } = snapshot;
	const fact = showingUpFact(streak);
	const lockFacts = lockFactsFor(fact);
	if (followUp) {
		const headline = {
			detail: C.followUp.detail,
			eyebrow: C.eyebrow.followUp,
			// The card's own words only when the server sent them (ADR 0005).
			headline: followUp.cardText ?? C.followUp.waiting,
			headlineShort: C.followUp.waiting,
			lockHeadline: C.followUp.waiting,
		};
		const url = widgetLink("check-in", { cardId: followUp.cardId });
		return payload("follow-up", headline, lockFacts, {
			label: C.followUp.action,
			url,
		});
	}
	if (letter) {
		const headline = {
			detail: C.letter.detail,
			eyebrow: C.eyebrow.letter,
			headline: C.letter.headline,
			headlineShort: C.letter.short,
			lockHeadline: C.letter.headline,
		};
		const url = widgetLink(`letters/read/${letter.letterId}`);
		return payload("letter", headline, lockFacts, {
			label: C.letter.action,
			url,
		});
	}
	if (evening && streakAtRisk(streak)) {
		const headline = {
			detail: C.streakAtRisk.detail(streak.current),
			eyebrow: C.eyebrow.streakAtRisk,
			headline: C.streakAtRisk.headline,
			headlineShort: C.streakAtRisk.short,
			lockHeadline: C.streakAtRisk.headline,
		};
		return payload("streak-at-risk", headline, lockFacts, {
			label: C.streakAtRisk.action,
			url: SIT,
		});
	}
	if (achievement) {
		const headline = {
			detail: C.achievement.detail,
			eyebrow: C.eyebrow.achievement,
			headline: achievement.title,
			headlineShort: C.achievement.short,
			lockHeadline: C.achievement.lock,
		};
		return payload("achievement", headline, lockFacts, {
			label: C.achievement.action,
			url: BADGES,
		});
	}
	const headline = factHeadline(fact, streak.showedUpToday);
	return payload("fact", headline, lockFacts, { label: C.vent, url: VENT });
}

/** The showing-up fact, in every form the widget draws it. */
interface ShowingUpFact {
	/** The number on its own, for the lock screen's circle. */
	count: string;
	/** Which count it is, for its symbol on the lock screen. */
	countKind: "streak" | "days";
	/** The caption over that number. */
	countLabel: string;
	/** The label over the headline: a streak, or days showed up. */
	eyebrow: string;
	headline: string;
	short: string;
}

/**
 * The streak while one is lit, else days showed up (which never resets, so
 * the widget never shows a 0 or a loss); null before a first day.
 */
function showingUpFact(streak: Streak): ShowingUpFact | null {
	if (streak.current > 0) {
		const day = C.streak(streak.current);
		return {
			count: String(streak.current),
			countKind: "streak",
			countLabel: C.lock.day,
			eyebrow: C.eyebrow.streak,
			headline: day,
			short: day,
		};
	}
	const days = streak.daysShowedUp;
	if (days > 0) {
		return {
			count: String(days),
			countKind: "days",
			countLabel: C.lock.days(days),
			eyebrow: C.eyebrow.daysShowedUp,
			headline: C.daysShowedUp(days),
			short: C.daysShowedUpShort(days),
		};
	}
	return null;
}

/**
 * With nothing waiting, the showing-up fact. Its quiet line says only that
 * today counts; before then it stays empty (the 18:00 headline speaks up).
 */
function factHeadline(
	fact: ShowingUpFact | null,
	showedUpToday: boolean
): Headline {
	const detail = showedUpToday ? C.detail.showedUp : "";
	if (!fact) {
		return {
			detail,
			eyebrow: C.eyebrow.daysShowedUp,
			headline: C.firstDay.headline,
			headlineShort: C.firstDay.short,
			lockHeadline: C.firstDay.headline,
		};
	}
	return {
		detail,
		eyebrow: fact.eyebrow,
		headline: fact.headline,
		headlineShort: fact.short,
		lockHeadline: fact.headline,
	};
}

/**
 * The circle, the inline line and the rectangle's title; before a first day,
 * only the name.
 */
function lockFactsFor(fact: ShowingUpFact | null): LockFacts {
	if (!fact) {
		return {
			lockCount: "",
			lockCountKind: "",
			lockCountLabel: "",
			lockInline: C.lock.name,
			lockTitle: "",
		};
	}
	return {
		lockCount: fact.count,
		lockCountKind: fact.countKind,
		lockCountLabel: fact.countLabel,
		lockInline: C.lock.inline(fact.short),
		lockTitle: fact.short,
	};
}
