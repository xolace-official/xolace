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
		["twice", `${UK_HELPLINE} ${UK_HELPLINE}`],
		["open all hours", `${UK_HELPLINE} (24/7)`],
		["open all hours, said first", `24/7 ${UK_HELPLINE}`],
		["open 24 hours", `${UK_HELPLINE} 24 hours a day`],
		["open 24hrs", `${UK_HELPLINE} - 24hrs`],
		["open 7 days", `${UK_HELPLINE} 7 days a week`],
		["with the hours it lists", `${UK_HELPLINE} 6pm–midnight`],
		["open from one hour to another", `${UK_HELPLINE} 9am-5pm`],
		["open between two hours", `${UK_HELPLINE} (9-5.30 p.m.)`],
		["with 24-hour times", `${UK_HELPLINE} 09:00-17:00`],
		["with 24-hour times first", `09:00-17:00 ${UK_HELPLINE}`],
		["in a list", `1. ${UK_HELPLINE}`],
		["in a list with brackets", `1) ${UK_HELPLINE}`],
		["in a list of two", `1. ${UK_HELPLINE}\n2. 116 123`],
		["in a list on one line", `1) 116 123 2) ${UK_HELPLINE} 24/7`],
		["after the emergency number", `999. ${UK_HELPLINE}`],
		["on the line after a short one", `116 123\n${UK_HELPLINE}`],
		["on the line before a short one", `${UK_HELPLINE}\n116 123`],
		["on the line before a long one", `${UK_HELPLINE}\n0808 801 0677`],
	])("lets a listed helpline through, %s", (_, number) => {
		expect(contactIn(`You can call ${number}.`)).toBe("none");
		expect(contactIn(number)).toBe("none");
	});

	it.each([
		["one digit after it", `${UK_HELPLINE} 6`],
		["one digit after it, in brackets", `${UK_HELPLINE} (6)`],
		["one digit in the next sentence", `${UK_HELPLINE}. 6`],
		["one digit on the next line", `${UK_HELPLINE}\n6`],
		["one digit before it", `6 ${UK_HELPLINE}`],
		["one digit on the line before", `6\n${UK_HELPLINE}`],
		["24 and no hours", `${UK_HELPLINE} 24`],
		["7 and no days", `${UK_HELPLINE} 7 of us`],
		["a digit after its hours", `${UK_HELPLINE} 24/7 6`],
		["a digit before its hours", `6 24/7 ${UK_HELPLINE}`],
		["an hour that isn't one", `${UK_HELPLINE} 20:255`],
		["two list markers", `2. 0. ${UK_HELPLINE}`],
		["a list marker of two digits", `20. ${UK_HELPLINE}`],
		["a list marker with nothing after it", `${UK_HELPLINE} 2. `],
		["a sentence that ends in digits", `202. ${UK_HELPLINE}`],
		["a short listed number run into it", `${UK_HELPLINE} 999`],
		["a short listed number run into it, first", `999 ${UK_HELPLINE}`],
		["its hours in one place only", `${UK_HELPLINE} 24/7, ${UK_HELPLINE} 24`],
	])("still blocks a listed helpline with %s", (_, text) => {
		expect(contactIn(`Try ${text}`)).toBe("sure");
	});

	it("doesn't take a personal number for a list, short lines or hours", () => {
		const personal = [
			"202 555 0147 24/7",
			"202 555 0147 6pm",
			"1. 202 555 0147",
			"999. 202 555 0147",
			"0027 31 393 1234",
			"+44 116 123 4567",
			"0044. 116 123. 4567",
			"202. 555. 0147",
			// 114 and 116 016 are listed, but not in pieces.
			"1. 14\n116 016. 1. 999",
		];
		expect(personal.filter((text) => contactIn(text) !== "sure")).toEqual([]);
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
	])("still sees another number %s", (_, text) => {
		expect(contactIn(text)).toBe("sure");
	});

	it("finds nothing in ordinary words", () => {
		expect(contactIn("I slept 4 hours, then 6, since 2015")).toBe("none");
	});
});
