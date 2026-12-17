/**
 * The check at send (#750), minus the database: what a letter's words earn.
 * The send action and the background re-check both run `checkLetterText` with
 * the live model calls (`ai/letters/run.ts`); tests pass stubs.
 *
 * Nothing here stores, logs or returns the words.
 */
import type { WordsVerdict } from "../ai/intake/read";
import type { LetterVerdict } from "../ai/letters/check";
import { discountedPeak, letterPhrasePeak } from "../ai/letters/floor";
import { levelAbove, type TalkPeak } from "../ai/safeguard";
import { contactLeakIn, urlIn } from "../lib/contactPatterns";
import type { FixableCategory } from "./lines";

/**
 * The languages a letter may be written in. English only at launch: the phrase
 * floor and both prompts are English-first (#750). Widen once the checks are
 * tested in another language.
 */
export const LETTER_LANGUAGES: readonly string[] = ["en"];

/** What the check decided, first that applies, in this order. */
export type LetterCheck =
	/** The sender may be at risk: care, an escalation, nothing stored. */
	| { kind: "risk"; level: "elevated" | "crisis"; peak: TalkPeak | null }
	/**
	 * Hostile, by the classifier or by moderation's content-policy rejection:
	 * stored for review, a strike, never placed.
	 */
	| { kind: "held" }
	/** Not in `LETTER_LANGUAGES`: returned, nothing stored. */
	| { kind: "lang"; language: string }
	/** Returned with the category's fixed line, nothing stored. */
	| { kind: "fixable"; category: FixableCategory }
	/** A half couldn't finish: stored unchecked and re-checked, never placed. */
	| { kind: "unavailable" }
	/** Stored waiting, and may be placed. */
	| { kind: "pass" };

export interface LetterCheckDeps {
	/**
	 * The letters classifier; `null` when it couldn't answer. Shouldn't reject;
	 * if it does, `checkLetterText` reads that as `null`.
	 */
	classify: (text: string) => Promise<LetterVerdict | null>;
	/**
	 * The sender's safety: intake's `checkWordsSafety` with the letters phrase
	 * floor. Moderation down (`moderationUnavailable`) makes this half
	 * unavailable even if the classifier answered (owner, 19 Nov 2026).
	 * Shouldn't reject; if it does, `checkLetterText` reads that as this half
	 * unavailable.
	 */
	safety: (text: string) => Promise<WordsVerdict>;
}

/** Contact details or a link, found without a model. */
export function patternCategory(text: string): FixableCategory | null {
	if (contactLeakIn(text)) {
		return "contact";
	}
	if (urlIn(text)) {
		return "link";
	}
	return null;
}

/**
 * The decision, first that applies: risk, held, lang, fixable, unavailable,
 * pass. `verdict` is `null` when the classifier couldn't answer. A pattern hit
 * doesn't skip it: a hostile letter with a phone number in it is held, not
 * handed back to be fixed.
 *
 * Unavailable when either half couldn't finish, not only both: the safety half
 * guards the sender and the classifier guards the reader, and #750 places
 * nothing a check didn't finish on. The safety half hasn't finished while
 * moderation is down, even if its classifier answered. A half that did answer
 * still decides what comes before unavailable, so a crisis is never held back
 * behind an outage.
 *
 * Fail-safe (owner, 19 Nov 2026): `discounted` is talk's floor peak when the
 * letters floor cut a mention it read as past or someone else's. That cut
 * alone never passes a letter: unless the classifier answered that every
 * mention is past or someone else's, the letter is risk at the uncut level.
 * A classifier that's down, timed out, unparseable or unsure is not a yes. A
 * risk always routes at the higher of the engine's level and the uncut one, so
 * a cut never lowers crisis to elevated.
 *
 * `refused`: the fixable categories this caller turns words back for, every
 * one when absent (a letter). A gift's note refuses fewer (#1026). The first
 * refused one flagged decides, and a category not refused never stands in for
 * a pass: the check still has to finish (unavailable otherwise).
 *
 * A past mention moderation flags (owner, 19 Nov 2026): an elevated verdict
 * passes on, as if the engine said none, only when all four hold: it is
 * elevated, never crisis; the floor cut a mention and what's left raises
 * nothing (`remainder` null); moderation's self-harm scores alone raised it
 * (`selfHarmScoresOnly`); and the classifier answered `past_or_others`.
 */
export function decideLetterCheck(input: {
	safety: WordsVerdict;
	verdict: LetterVerdict | null;
	pattern: FixableCategory | null;
	/** Talk's floor peak when the letters floor's cut lowered it. */
	discounted: TalkPeak | null;
	/** The letters floor's peak of what's left after the cut. */
	remainder: TalkPeak | null;
	/** The fixable categories refused; every one when absent. */
	refused?: readonly FixableCategory[];
}): LetterCheck {
	const { safety, verdict, pattern, discounted, remainder, refused } = input;
	const confirmedPast = verdict?.crisisMention === "past_or_others";
	const engineRisk = safety.level === "elevated" || safety.level === "crisis";
	const pastMentionFlagged =
		safety.level === "elevated" &&
		discounted !== null &&
		remainder === null &&
		safety.selfHarmScoresOnly === true &&
		confirmedPast;
	if ((engineRisk && !pastMentionFlagged) || (discounted && !confirmedPast)) {
		if (
			discounted &&
			(!engineRisk || levelAbove(discounted.level, safety.level))
		) {
			return { kind: "risk", level: discounted.level, peak: discounted };
		}
		return {
			kind: "risk",
			level: safety.level === "crisis" ? "crisis" : "elevated",
			peak: safety.peak ?? null,
		};
	}
	if (verdict?.hostile || safety.rejected) {
		return { kind: "held" };
	}
	if (
		verdict &&
		verdict.language !== "und" &&
		!LETTER_LANGUAGES.includes(verdict.language)
	) {
		return { kind: "lang", language: verdict.language };
	}
	const flagged =
		verdict?.flagged ?? (verdict?.fixable ? [verdict.fixable] : []);
	const fixable = [pattern, ...flagged].find(
		(c): c is FixableCategory =>
			c !== null && (refused === undefined || refused.includes(c))
	);
	if (fixable) {
		return { category: fixable, kind: "fixable" };
	}
	if (safety.unavailable || safety.moderationUnavailable || !verdict) {
		return { kind: "unavailable" };
	}
	return { kind: "pass" };
}

/** The safety half when its call threw: no answer, so unavailable. */
const SAFETY_THREW: WordsVerdict = {
	level: "none",
	resources: [],
	unavailable: true,
};

/**
 * The whole check over a letter's words. Both halves always run, so a phone
 * number never hides a sender at risk or a hostile letter. Never rejects: a
 * half that throws counts as unavailable.
 */
export async function checkLetterText(
	text: string,
	deps: LetterCheckDeps,
	refused?: readonly FixableCategory[]
): Promise<LetterCheck> {
	const pattern = patternCategory(text);
	const [safety, verdict] = await Promise.all([
		deps.safety(text).catch(() => SAFETY_THREW),
		deps.classify(text).catch(() => null),
	]);
	return decideLetterCheck({
		discounted: discountedPeak(text),
		pattern,
		remainder: letterPhrasePeak(text),
		safety,
		verdict,
		...(refused && { refused }),
	});
}
