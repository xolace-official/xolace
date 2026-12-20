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

function hits(pattern: ContactPattern, text: string): boolean {
	const re = new RegExp(pattern.source, `${pattern.flags}g`);
	for (const match of text.matchAll(re)) {
		const digits = match[0].replace(/\D/g, "").length;
		const groups = match[0].match(/\d+/g)?.length ?? 1;
		if (
			digits >= (pattern.minDigits ?? 0) &&
			digits / groups >= (pattern.minDigitsPerGroup ?? 0)
		) {
			return true;
		}
	}
	return false;
}

export function contactLeakIn(text: string): boolean {
	return (
		CONTACT_PATTERNS.some((p) => hits(p, text)) || hits(EMAIL_PATTERN, text)
	);
}

export function urlIn(text: string): boolean {
	return hits(URL_PATTERN, text) || hits(BARE_DOMAIN_PATTERN, text);
}
