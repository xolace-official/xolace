import { contactsIn, urlIn } from "../../lib/contactPatterns";
import { COUNTRY_RESOURCES, type CountryCode } from "../../lib/crisisResources";

/**
 * What the contact regex makes of a chat message (ADR 0017). Letters read the same patterns
 * (`lib/contactPatterns.ts`) and block on every one; only chat tells these apart.
 */

/**
 * `sure` blocks at once. `unclear` is a mention of Instagram and nothing else: it may be a
 * memory, so the message goes out only when the Decisions API is clear that nobody is
 * sharing contact details. A helpline we list is `none`. Any other phone number is `sure`:
 * the Decisions API believes whoever calls their own number a helpline
 * (`__evals__/report.md`).
 */
export type Contact = "none" | "unclear" | "sure";

const INSTAGRAM = /^insta(gram)?$/i;
const PHONE = /^\+?\d[\d\s().-]*$/;
const NOT_DIGITS = /\D/g;
/** A number in a listed value or in its note. Fewer digits are an hour, as in "24/7". */
const NUMBER = /\+?\d[\d-]+\d/g;
/** What can stand between the digits of one number, or between two. */
const GAP = /^[+\s().-]*/;
const GROUP = /^\d+/;
/** A gap that ends a sentence, a line or a list marker, so what follows starts anew. */
const BREAK = /[.)]\s|\n/;
const LIST_MARKER = /^[1-9][.)]\s/;
const HOURS =
	/^(?:24\/7|24[\s-]?(?:hours?|hrs?|h)|7 days|(?:[01]?\d|2[0-3]):[0-5]\d(?:\s?[-–]\s?(?:[01]?\d|2[0-3]):[0-5]\d)?|(?:(?:1[0-2]|0?[1-9])(?:[:.][0-5]\d)?\s?[-–]\s?)?(?:1[0-2]|0?[1-9])(?:[:.][0-5]\d)?\s?[ap]\.?m)\b/i;
/** Hours whose last digits a run starts with: the "24/" of "24/7", the "17:" of "17:00". */
const HOURS_CUT = /(?:\d{1,2}:\d{2}\s?[-–]\s?)?\d{1,2}[:/]$/;
const ENDS_IN_DIGIT = /\d[+\s().-]*$/;
/**
 * Counted before a dialling prefix is added: with one, a short code such as 31393 is as long
 * as somebody's number.
 */
const LINE_MIN_DIGITS = 9;

const CALLING_CODES: Record<CountryCode, string> = {
	AU: "61",
	CA: "1",
	DE: "49",
	FR: "33",
	GB: "44",
	GH: "233",
	KE: "254",
	NG: "234",
	US: "1",
	ZA: "27",
};

const without = (prefix: string, digits: string) =>
	digits.startsWith(prefix) ? digits.slice(prefix.length) : digits;

/** The digits a listed number can be written with, from inside its country or outside it. */
function waysToDial(listed: string, code: string): string[] {
	const digits = listed.replace(NOT_DIGITS, "");
	if (digits.length < LINE_MIN_DIGITS) {
		return [];
	}
	const isLocal = digits.startsWith("0") && !digits.startsWith("00");
	const local = isLocal ? digits : without(code, without("00", digits));
	const own = without("0", local);
	const prefixes =
		code === "1" ? ["", "1", "001"] : ["0", code, `${code}0`, `00${code}`];
	return [digits, ...prefixes.map((prefix) => prefix + own)];
}

const COUNTRIES = Object.keys(COUNTRY_RESOURCES) as CountryCode[];

const numbersOf = (country: CountryCode): string[] =>
	COUNTRY_RESOURCES[country].resources
		.filter(({ type }) => type !== "url")
		.flatMap(
			({ description = "", value }) =>
				`${value} ${description}`.match(NUMBER) ?? []
		);

/** Every way to write the listed lines that are as long as somebody's number. */
const LINES = new Set(
	COUNTRIES.flatMap((country) =>
		numbersOf(country).flatMap((number) =>
			waysToDial(number, CALLING_CODES[country])
		)
	)
);
const LINE_MAX_DIGITS = Math.max(...[...LINES].map(({ length }) => length));

/** The rest, and the emergency numbers. They could be part of somebody's number. */
const SHORT_LINES = new Set(
	COUNTRIES.flatMap((country) => [
		COUNTRY_RESOURCES[country].emergencyNumber,
		...numbersOf(country),
	])
		.map((number) => number.replace(NOT_DIGITS, ""))
		.filter(({ length }) => length < LINE_MIN_DIGITS)
);

const lengthOf = (pattern: RegExp, text: string): number =>
	pattern.exec(text)?.[0].length ?? 0;

/** Whether the next digits, if there are any, are no part of what comes before the gap. */
function endsHere(rest: string): boolean {
	const gap = rest.slice(0, lengthOf(GAP, rest));
	const next = rest.slice(gap.length);
	return (
		BREAK.test(gap) || LIST_MARKER.test(next) || lengthOf(GROUP, next) === 0
	);
}

/**
 * How much of the text, from its start, is one listed number. A short one counts only in one
 * piece and where nothing runs into it: `startsAnew` says so for what came before.
 */
function listedLength(text: string, startsAnew: boolean): number {
	let digits = "";
	let length = 0;
	let mayBeShort = startsAnew;
	for (let end = 0; digits.length < LINE_MAX_DIGITS; ) {
		const from = end + lengthOf(GAP, text.slice(end));
		mayBeShort &&= digits === "" || !BREAK.test(text.slice(end, from));
		end = from + lengthOf(GROUP, text.slice(from));
		if (end === from) {
			break;
		}
		digits += text.slice(from, end);
		const isShort =
			mayBeShort && SHORT_LINES.has(digits) && endsHere(text.slice(end));
		if (isShort || LINES.has(digits)) {
			length = end;
		}
	}
	return length;
}

/** Where to start reading a run: at the hours it cuts in two, if it does. */
function startOf(text: string, at: number): number {
	const from = at - lengthOf(HOURS_CUT, text.slice(0, at));
	const areHours =
		HOURS.test(text.slice(from)) && !ENDS_IN_DIGIT.test(text.slice(0, from));
	return areHours ? from : at;
}

/**
 * Whether every digit from here on belongs to a listed number, to its opening hours or to the
 * marker of a list it is in, up to the first thing that isn't a gap. One loose digit could make
 * it somebody else's number.
 */
function isAllListed(text: string, at: number): boolean {
	let rest = text.slice(startOf(text, at));
	let startsAnew = true;
	let hasListed = false;
	for (;;) {
		const gap = rest.slice(0, lengthOf(GAP, rest));
		rest = rest.slice(gap.length);
		if (lengthOf(GROUP, rest) === 0) {
			return hasListed;
		}
		startsAnew ||= BREAK.test(gap);
		const marker = lengthOf(LIST_MARKER, rest);
		const inList = marker > 0 ? listedLength(rest.slice(marker), true) : 0;
		const listed = listedLength(rest, startsAnew);
		const read = listed || (inList && marker + inList) || lengthOf(HOURS, rest);
		if (read === 0) {
			return false;
		}
		hasListed ||= listed + inList > 0;
		startsAnew = false;
		rest = rest.slice(read);
	}
}

export function contactIn(text: string): Contact {
	const found = contactsIn(text).filter(
		({ at, written }) => !(PHONE.test(written) && isAllListed(text, at))
	);
	if (found.length === 0) {
		return "none";
	}
	const isOnlyInstagram = found.every(({ written }) => INSTAGRAM.test(written));
	return isOnlyInstagram && !urlIn(text) ? "unclear" : "sure";
}
