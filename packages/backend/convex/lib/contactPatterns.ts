/**
 * Each pattern is a `source` and JS `flags`, not a Go regex: Stream's matcher
 * takes the case flag inline (`(?i)`), which JS can't parse. `streamSetup` adds
 * it back. Sources stay inside RE2 (no lookaround, no backreferences), which
 * Stream needs.
 */

export interface ContactPattern {
	flags: string;
	/**
	 * Stream can't count, so its list leaves this out.
	 */
	minDigits?: number;
	minDigitsPerGroup?: number;
	source: string;
}

const PHONE_MIN_DIGITS = 9;
const PHONE_MIN_DIGITS_PER_GROUP = 2;

export const CONTACT_PATTERNS: readonly ContactPattern[] = [
	{
		flags: "",
		minDigits: PHONE_MIN_DIGITS,
		minDigitsPerGroup: PHONE_MIN_DIGITS_PER_GROUP,
		source: String.raw`\+?\d[\d\s().-]{7,}\d`,
	},
	{ flags: "", source: String.raw`(^|\s)@[A-Za-z0-9_.]{3,}` },
	{
		flags: "i",
		source: String.raw`\b(whatsapp|telegram|snapchat|instagram|insta)\b`,
	},
	{ flags: "i", source: String.raw`\b(my|on|via)\s+(ig|snap|signal)\b` },
];

const EMAIL_PATTERN: ContactPattern = {
	flags: "i",
	source: String.raw`[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}`,
};

/**
 * Stream has its own (`url_detection_v1`), so only letters read these.
 */
const URL_PATTERN: ContactPattern = {
	flags: "i",
	source: String.raw`(\bhttps?://|\bwww\.)\S+`,
};

const BARE_DOMAIN_PATTERN: ContactPattern = {
	flags: "",
	source: String.raw`\b[A-Za-z0-9-]+\.(com|net|org|io|co|me|app|ly|gg|link|xyz|info|tv)\b`,
};

export function streamRegexOf(pattern: ContactPattern): string {
	return pattern.flags.includes("i") ? `(?i)${pattern.source}` : pattern.source;
}

/** A contact detail as it is written, and where in the text it starts. */
interface Found {
	at: number;
	written: string;
}

function matchesOf(pattern: ContactPattern, text: string): Found[] {
	const re = new RegExp(pattern.source, `${pattern.flags}g`);
	return [...text.matchAll(re)].flatMap(({ 0: match, index }) => {
		const digits = match.replace(/\D/g, "").length;
		const groups = match.match(/\d+/g)?.length ?? 1;
		return digits >= (pattern.minDigits ?? 0) &&
			digits / groups >= (pattern.minDigitsPerGroup ?? 0)
			? [{ at: index, written: match }]
			: [];
	});
}

const hits = (pattern: ContactPattern, text: string): boolean =>
	matchesOf(pattern, text).length > 0;

/** Every contact detail in a text. */
export const contactsIn = (text: string): Found[] =>
	[...CONTACT_PATTERNS, EMAIL_PATTERN].flatMap((p) => matchesOf(p, text));

export function contactLeakIn(text: string): boolean {
	return contactsIn(text).length > 0;
}

export function urlIn(text: string): boolean {
	return hits(URL_PATTERN, text) || hits(BARE_DOMAIN_PATTERN, text);
}
