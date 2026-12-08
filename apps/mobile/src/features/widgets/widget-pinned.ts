import { removeEmDash } from "@/lib/text/plain-dashes";
import type { PinnedView, WidgetPayload } from "@/lib/widgets/payload";
import { widgetLink } from "@/lib/widgets/payload";
import { WIDGET_COPY as C } from "./copy";
import type { Streak, WidgetSnapshot } from "./widget-headline";

/**
 * What a pinned widget shows (#956): each thing it can be pinned to, and each
 * quick action it can offer, at one moment. Worked out from the snapshot as
 * it stands then (past midnight the streak has lapsed here too), never from
 * the headline Xolace chose, so a pinned widget keeps to its one thing.
 */

const P = C.pinned;

/** Every pinned view, for the payload's `pinned`. */
export function pinnedViews(snapshot: WidgetSnapshot): WidgetPayload["pinned"] {
	const { streak } = snapshot;
	return {
		daysShowedUp: daysView(streak),
		quote: quoteView(snapshot.quote),
		sparks: sparksView(snapshot.sparks),
		streak: streakView(streak),
	};
}

/**
 * Every quick action, for the payload's `quickActions`. Check in opens the
 * waiting check-in when there is one, else Reflect: the check-in screen has
 * nothing to show without a card.
 */
export function quickActions(
	snapshot: WidgetSnapshot
): WidgetPayload["quickActions"] {
	const { followUp } = snapshot;
	return {
		checkIn: {
			label: P.actions.checkIn,
			url: followUp
				? widgetLink("check-in", { cardId: followUp.cardId })
				: widgetLink("reflect"),
		},
		sit: { label: P.actions.sit, url: widgetLink("sit-with-this") },
		talk: { label: P.actions.talk, url: widgetLink("talk") },
		vent: { label: P.actions.vent, url: widgetLink("voice-vent") },
	};
}

/** The quiet line a showing-up count carries once today counts. */
const todayLine = (streak: Streak) =>
	streak.showedUpToday ? C.detail.showedUp : "";

/** A count drawn large, with its lock-screen forms. */
function countView(count: {
	/** The label over the headline. */
	eyebrow: string;
	/** The number itself, for the lock-screen circle. */
	value: number;
	/** The circle's word under the number. */
	label: string;
	/** The full line; also the lock-screen rectangle's. */
	line: string;
	/** The small widget's line; also the inline one's. */
	short: string;
	/** The quiet line under it, or "". */
	detail: string;
	/** Which count it is, for its symbol on the lock screen. */
	kind: PinnedView["lockCountKind"];
}): PinnedView {
	return {
		detail: count.detail,
		eyebrow: count.eyebrow,
		headline: count.line,
		headlineShort: count.short,
		kind: "fact",
		lockCount: String(count.value),
		lockCountKind: count.kind,
		lockCountLabel: count.label,
		lockHeadline: count.line,
		lockInline: C.lock.inline(count.short),
		lockTitle: count.short,
	};
}

/** A line with no number for the circle, which then shows the name. */
function wordsView(
	kind: PinnedView["kind"],
	eyebrow: string,
	headline: string,
	short: string,
	detail = ""
): PinnedView {
	return {
		detail,
		eyebrow,
		headline,
		headlineShort: short,
		kind,
		lockCount: "",
		lockCountKind: "",
		lockCountLabel: "",
		lockHeadline: headline,
		lockInline: C.lock.name,
		lockTitle: "",
	};
}

function streakView(streak: Streak): PinnedView {
	if (streak.current === 0) {
		return wordsView(
			"fact",
			C.eyebrow.streak,
			P.streakStart.headline,
			P.streakStart.short
		);
	}
	const day = C.streak(streak.current);
	return countView({
		detail: todayLine(streak),
		eyebrow: C.eyebrow.streak,
		kind: "streak",
		label: C.lock.day,
		line: day,
		short: day,
		value: streak.current,
	});
}

function daysView(streak: Streak): PinnedView {
	const days = streak.daysShowedUp;
	if (days === 0) {
		return wordsView(
			"fact",
			C.eyebrow.daysShowedUp,
			C.firstDay.headline,
			C.firstDay.short
		);
	}
	return countView({
		detail: todayLine(streak),
		eyebrow: C.eyebrow.daysShowedUp,
		kind: "days",
		label: C.lock.days(days),
		line: C.daysShowedUp(days),
		short: C.daysShowedUpShort(days),
		value: days,
	});
}

function sparksView(sparks: WidgetSnapshot["sparks"]): PinnedView {
	const count = P.sparks.count(sparks.balance);
	const latest = sparks.latestBadge
		? P.sparks.latest(sparks.latestBadge.title)
		: "";
	return countView({
		detail: latest,
		eyebrow: C.eyebrow.sparks,
		kind: "sparks",
		label: P.sparks.label,
		line: count,
		short: count,
		value: sparks.balance,
	});
}

/**
 * The personal quote when the server sent one (it does only with Plus),
 * else the curated one. Its words may show on a public surface (ADR 0005).
 */
function quoteView(quote: WidgetSnapshot["quote"]): PinnedView {
	const chosen = quote.personal
		? { detail: P.quote.personal, text: quote.personal.text }
		: quote.curated && { detail: P.quote.curated, text: quote.curated.text };
	if (!chosen) {
		return wordsView("quote", P.quote.curated, P.quote.none, P.quote.noneShort);
	}
	const text = removeEmDash(chosen.text);
	// The label rides as both: the eyebrow (iOS) and the quiet line (Android).
	return wordsView("quote", chosen.detail, text, text, chosen.detail);
}
