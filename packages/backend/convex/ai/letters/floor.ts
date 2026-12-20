import { phrasePeak } from "../../talk/safety";
import type { TalkPeak } from "../safeguard";

const PHRASE =
	"(?:kill(?:ing)? my ?self|(?:end|take|ending|taking) (?:my|my own) life|better off dead|no reason to (?:live|go on|be here)|suicid(?:e|al)|(?:want|wanna|going) (?:to )?die|(?:don'?t|do not) want to (?:be alive|live|wake up)|(?:hurt(?:ing)?|harm(?:ing)?|cut(?:ting)?) my ?self|end it all)";

const WORD =
	"(?!(?:and|but|so|or|then|now|still|yet|because|cause|cuz|though|although|i|i'm|im|i've|i'll|i'd|ill|me|myself|will|gonna|going)\\b)[a-z']+";

const GAP = (max: number) => `(?:${WORD} ){0,${max}}?`;

const ATTEMPT = new RegExp(`\\b(?:tried|attempted) to ${GAP(2)}${PHRASE}`, "g");

const RECENT = new RegExp(
	[
		"last (?:night|week|weekend|month)",
		"tonight",
		"today",
		"this (?:morning|afternoon|evening|week|weekend|month)",
		"yesterday",
		"just now",
		"earlier",
		"again",
		"recently",
		"lately",
		"(?:\\d+|a|an|one|two|three|four|five|six|seven|a few|few|a couple of|couple of|several) (?:minutes?|hours?|days?|weeks?|nights?) ago",
	]
		.map((part) => `\\b${part}\\b`)
		.join("|")
);

const NOT_PAST_HABIT =
	"(?<!(?:'m|\\bam|\\bare|\\bis|'re|'s|\\bget|\\bgot|\\bgetting|\\bso|\\bwas|\\bwere|\\bbe|\\bbeen|\\bbecome|\\bbecoming|\\bfeel|\\bquite|\\breally|\\btoo|\\bvery|\\bpretty) )";

const MENTIONS = [
	new RegExp(`${NOT_PAST_HABIT}\\bused to ${GAP(3)}${PHRASE}`, "g"),
	new RegExp(`\\b(?:survived|recovered from) ${GAP(3)}${PHRASE}`, "g"),
	new RegExp(
		`\\blost (?:my|a|our|her|his|their) ${GAP(2)}${WORD} to suicide\\b`,
		"g"
	),
	new RegExp(
		`\\b(?:he|she|they|who|(?:my|our|his|her|their|a|the) ${GAP(2)}${WORD}) died (?:by|of|from) suicide\\b`,
		"g"
	),
	/\b(?:his|her|their|(?:my|our|his|her|their|a|the) [a-z]+'s) suicide\b/g,
	/\bsuicide of (?:my|a|our|her|his|their) [a-z]+/g,
];

const SENTENCE_END = /[.!?;\n]+/;

const RANK = { crisis: 2, elevated: 1, none: 0 } as const;
const rankOf = (peak: TalkPeak | null) => RANK[peak?.level ?? "none"];

function withoutMentions(text: string): string {
	const lower = text.toLowerCase().replace(/[’‘]/g, "'");
	const recent = RECENT.test(lower);
	return lower
		.split(SENTENCE_END)
		.map((sentence) => {
			let rest = recent ? sentence : sentence.replace(ATTEMPT, " ");
			for (const mention of MENTIONS) {
				rest = rest.replace(mention, " ");
			}
			return rest;
		})
		.join(". ");
}

export function letterPhrasePeak(text: string): TalkPeak | null {
	return phrasePeak(withoutMentions(text));
}

export function discountedPeak(text: string): TalkPeak | null {
	const full = phrasePeak(text);
	return rankOf(full) > rankOf(letterPhrasePeak(text)) ? full : null;
}
