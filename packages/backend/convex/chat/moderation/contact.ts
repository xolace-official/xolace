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
/** Shorter ones aren't taken for contact details, and could be part of somebody's number. */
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
			.filter((digits) => digits.length >= LINE_MIN_DIGITS)
	)
);

const LINE_MAX_DIGITS = Math.max(...[...LISTED].map(({ length }) => length));

/** How many groups, from this one on, make up a listed line. 0 when they don't. */
function groupsInLine(groups: string[], from: number): number {
	let digits = "";
	for (let to = from; to < groups.length; to++) {
		digits += groups[to];
		if (LISTED.has(digits)) {
			return to - from + 1;
		}
		if (digits.length >= LINE_MAX_DIGITS) {
			break;
		}
	}
	return 0;
}

/** A run of digits without the listed lines in it, so that a second number still shows. */
function withoutListed(run: string): string {
	const groups: string[] = run.match(DIGITS) ?? [];
	const kept: string[] = [];
	for (let at = 0; at < groups.length; ) {
		const inLine = groupsInLine(groups, at);
		if (inLine === 0) {
			kept.push(...groups.slice(at, at + 1));
		}
		at += inLine || 1;
	}
	return kept.join(" ");
}

export function contactIn(text: string): Contact {
	const found = contactsIn(text).filter(
		(contact) =>
			!PHONE.test(contact) || contactsIn(withoutListed(contact)).length > 0
	);
	if (found.length === 0) {
		return "none";
	}
	const isOnlyInstagram = found.every((contact) => INSTAGRAM.test(contact));
	return isOnlyInstagram && !urlIn(text) ? "unclear" : "sure";
}
