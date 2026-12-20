import type { WordsVerdict } from "../ai/intake/read";
import type { LetterVerdict } from "../ai/letters/check";
import { discountedPeak, letterPhrasePeak } from "../ai/letters/floor";
import { levelAbove, type TalkPeak } from "../ai/safeguard";
import { contactLeakIn, urlIn } from "../lib/contactPatterns";
import type { FixableCategory } from "./lines";

export const LETTER_LANGUAGES: readonly string[] = ["en"];

export type LetterCheck =
	| { kind: "risk"; level: "elevated" | "crisis"; peak: TalkPeak | null }
	| { kind: "held" }
	| { kind: "lang"; language: string }
	| { kind: "fixable"; category: FixableCategory }
	| { kind: "unavailable" }
	| { kind: "pass" };

export interface LetterCheckDeps {
	classify: (text: string) => Promise<LetterVerdict | null>;
	safety: (text: string) => Promise<WordsVerdict>;
}

export function patternCategory(text: string): FixableCategory | null {
	if (contactLeakIn(text)) {
		return "contact";
	}
	if (urlIn(text)) {
		return "link";
	}
	return null;
}

export function decideLetterCheck(input: {
	safety: WordsVerdict;
	verdict: LetterVerdict | null;
	pattern: FixableCategory | null;
	discounted: TalkPeak | null;
	remainder: TalkPeak | null;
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

const SAFETY_THREW: WordsVerdict = {
	level: "none",
	resources: [],
	unavailable: true,
};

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
