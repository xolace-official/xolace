import { contactsIn, urlIn } from "../../lib/contactPatterns";
import { COUNTRY_RESOURCES, type CountryCode } from "../../lib/crisisResources";

/**
 * What the contact regex makes of a chat message (ADR 0017). Letters read the same patterns
 * (`lib/contactPatterns.ts`) and block on every one; only chat tells these apart.
 */

/**
 * `sure` blocks at once. `unclear` is a mention of Instagram and nothing else: it may be a
 * memory, so the message goes out only when the Decisions API is clear that nobody is
 * sharing contact details. A phone number is never unclear, unless it is a helpline we list:
 * the Decisions API believes whoever calls their own number one (`__evals__/report.md`).
 */
export type Contact = "none" | "unclear" | "sure";

const INSTAGRAM = /^insta(gram)?$/i;
const PHONE = /^\+?\d[\d\s().-]*$/;
const DIGITS = /\d+/g;
const NOT_DIGITS = /\D/g;
/** A number in a listed value or in its note. */
const NUMBER = /\+?\d[\d-]*\d/g;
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

const LISTED = new Set(
	(Object.keys(COUNTRY_RESOURCES) as CountryCode[]).flatMap((country) =>
		COUNTRY_RESOURCES[country].resources
			.filter(({ type }) => type !== "url")
			.flatMap(({ description = "", value }) =>
				`${value} ${description}`.match(NUMBER)
			)
			.flatMap((number) =>
				number ? waysToDial(number, CALLING_CODES[country]) : []
			)
	)
);

const LINE_MAX_DIGITS = Math.max(...[...LISTED].map(({ length }) => length));

/** How many groups, from this one on, make up a listed line. 0 when they don't. */
function groupsInLine(groups: string[], from: number): number {
	let digits = "";
	let inLine = 0;
	for (let to = from; to < groups.length; to++) {
		digits += groups[to];
		if (digits.length > LINE_MAX_DIGITS) {
			break;
		}
		if (LISTED.has(digits)) {
			inLine = to - from + 1;
		}
	}
	return inLine;
}

/**
 * Whether listed lines make up all of a run of digits. Any digit beside them could make it
 * somebody else's number, but for the hours they are open.
 */
function isAllListed(run: string, text: string): boolean {
	const groups: string[] = run.match(DIGITS) ?? [];
	if (groups.at(-1) === "24" && text.includes(`${run}/7`)) {
		groups.pop();
	}
	for (let at = 0; at < groups.length; ) {
		const inLine = groupsInLine(groups, at);
		if (inLine === 0) {
			return false;
		}
		at += inLine;
	}
	return true;
}

export function contactIn(text: string): Contact {
	const found = contactsIn(text).filter(
		(contact) => !(PHONE.test(contact) && isAllListed(contact, text))
	);
	if (found.length === 0) {
		return "none";
	}
	const isOnlyInstagram = found.every((contact) => INSTAGRAM.test(contact));
	return isOnlyInstagram && !urlIn(text) ? "unclear" : "sure";
}
