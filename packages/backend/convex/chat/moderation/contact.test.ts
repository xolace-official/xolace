import { describe, expect, it } from "vitest";
import { contactLeakIn } from "../../lib/contactPatterns";
import { LISTED_NUMBERS, UK_HELPLINE } from "../../lib/crisisResources.helpers";
import { contactIn } from "./contact";

const DIGIT_PAIR = /(\d\d)(?=\d)/g;
const NOT_DIGITS = /\D/g;
const [AREA, FIRST, LAST] = UK_HELPLINE.split(" ");

describe("contactIn", () => {
	it.each([
		["a handle", "I'm @quiet.river"],
		["an email", "write to quiet@example.com"],
		["another app", "we could talk on WhatsApp"],
		["a short name for an app", "dm me on ig"],
		["Instagram with a handle", "I'm @amara.k on Instagram"],
		["Instagram with a link", "instagram.com/amara.k"],
		["Instagram beside another app", "Instagram or Telegram?"],
		["a phone number with a handle", "202 555 0147, or @quiet.river"],
		["a handle made of digits", "find @2025550147"],
		["a phone number", "202 555 0147"],
		["a helpline that isn't listed", "Ring 202 555 0123, it's free"],
		["a phone number beside Instagram", "Instagram, or 202 555 0147"],
	])("is sure of %s", (_, text) => {
		expect(contactIn(text)).toBe("sure");
	});

	it.each([
		["Instagram, mentioned", "I saw it on Instagram"],
		["Instagram, with a name", "I'm amara.k on insta"],
		["Instagram beside a listed helpline", `On Instagram: ${UK_HELPLINE}`],
	])("leaves %s to be judged by its meaning", (_, text) => {
		expect(contactIn(text)).toBe("unclear");
	});

	it.each([
		["with spaces", UK_HELPLINE],
		["with no spaces", `${AREA}${FIRST}${LAST}`],
		["grouped otherwise", `(${AREA}${FIRST}).${LAST}`],
		["from abroad", `+44 800 ${FIRST} ${LAST}`],
		["from abroad, with its first 0", `+44 (0)800 ${FIRST} ${LAST}`],
		["dialled from abroad", `0044 800 ${FIRST} ${LAST}`],
		["with its hours", `${UK_HELPLINE} (24/7)`],
		["twice", `${UK_HELPLINE} ${UK_HELPLINE}`],
	])("lets a listed helpline through, %s", (_, number) => {
		expect(contactIn(`You can call ${number}.`)).toBe("none");
	});

	it("lets every listed number through, as it is listed", () => {
		expect(LISTED_NUMBERS.length).toBeGreaterThan(50);
		expect(
			LISTED_NUMBERS.filter((number) => contactIn(number) !== "none")
		).toEqual([]);
	});

	it("takes no listed number, short or long, for one with more digits around it", () => {
		const codes = ["1", "27", "33", "44", "49", "61", "233", "234", "254"];
		const prefixes = codes.flatMap((code) => [
			`+${code} `,
			`+${code} 0`,
			`+${code} (0)`,
			`00${code} `,
			`00${code}0`,
			code,
		]);
		const missed = LISTED_NUMBERS.flatMap((listed) => {
			const digits = listed.replace(NOT_DIGITS, "");
			return [listed, digits, digits.replace(DIGIT_PAIR, "$1 ")];
		})
			.flatMap((number) =>
				["", "0", ...prefixes].map((prefix) => prefix + number)
			)
			.flatMap((number) => [
				`${number}7`,
				`${number} 7`,
				`${number}1234`,
				`${number} 12 34`,
				// A + starts a number, so digits before it are no part of it.
				...(number.includes("+")
					? []
					: [`7${number}`, `7 ${number}`, `12 34 ${number}`]),
			])
			.filter((text) => contactLeakIn(text) && contactIn(text) !== "sure");
		expect(missed.slice(0, 20)).toEqual([]);
	});

	it.each([
		["after it", `${UK_HELPLINE} 202 555 0147`],
		["apart from it", `${UK_HELPLINE}, or me on 202 555 0147`],
		["around it", `202 ${UK_HELPLINE} 555 0147`],
		["before its hours", "202 555 0147 24/7"],
	])("still sees another number %s", (_, text) => {
		expect(contactIn(text)).toBe("sure");
	});

	it("finds nothing in ordinary words", () => {
		expect(contactIn("I slept 4 hours, then 6, since 2015")).toBe("none");
	});
});
