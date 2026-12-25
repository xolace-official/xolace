import { describe, expect, it } from "vitest";
import { COUNTRY_RESOURCES } from "../../lib/crisisResources";
import { contactIn } from "./contact";

const LISTED_NUMBER = /\+?\d[\d-]+\d/g;

describe("contactIn", () => {
	it.each([
		["a handle", "I'm @quiet.river"],
		["an email", "write to quiet@example.com"],
		["another app", "we could talk on WhatsApp"],
		["a short name for an app", "dm me on ig"],
		["Instagram with a handle", "I'm @amara.k on Instagram"],
		["Instagram with a link", "instagram.com/amara.k"],
		["Instagram beside another app", "Instagram or Telegram?"],
		["a phone number with a handle", "024 412 3456, or @quiet.river"],
		["a handle made of digits", "find @0244123456"],
		["a phone number", "024 412 3456"],
		["a helpline that isn't listed", "Ring 0800 555 0123, it's free"],
		["a phone number beside Instagram", "Instagram, or 024 412 3456"],
	])("is sure of %s", (_, text) => {
		expect(contactIn(text)).toBe("sure");
	});

	it.each([
		["Instagram, mentioned", "I saw it on Instagram"],
		["Instagram, with a name", "I'm amara.k on insta"],
		["Instagram beside a listed helpline", "On Instagram: 0800 689 5652"],
	])("leaves %s to be judged by its meaning", (_, text) => {
		expect(contactIn(text)).toBe("unclear");
	});

	it.each([
		["as listed", "0800-689-5652"],
		["with spaces", "0800 689 5652"],
		["with no spaces", "08006895652"],
		["grouped otherwise", "(080) 0689.5652"],
		["from abroad", "+44 800 689 5652"],
		["from abroad, with its first 0", "+44 (0)800 689 5652"],
		["dialled from abroad", "0044 800 689 5652"],
		["before other digits", "0800 689 5652 (24/7)"],
		["named only in another line's note", "0800 111 0222"],
		["twice", "0800 689 5652 0800 689 5652"],
	])("lets a listed helpline through, %s", (_, number) => {
		expect(contactIn(`You can call ${number}.`)).toBe("none");
	});

	it("lets every listed number through, as it is listed", () => {
		const numbers = Object.values(COUNTRY_RESOURCES)
			.flatMap(({ resources }) =>
				resources.filter(({ type }) => type !== "url")
			)
			.flatMap(({ description = "", value }) =>
				`${value} ${description}`.match(LISTED_NUMBER)
			);
		expect(numbers.length).toBeGreaterThan(50);
		expect(
			numbers.filter((number) => number && contactIn(number) !== "none")
		).toEqual([]);
	});

	it.each([
		["after it", "0800 689 5652 024 412 3456"],
		["apart from it", "0800 689 5652, or me on 024 412 3456"],
		["around it", "024 0800 689 5652 412 3456"],
		["made by changing its last digit", "0800 689 5653"],
		["made by adding to it", "0800 689 56521"],
	])("still sees another number %s", (_, text) => {
		expect(contactIn(text)).toBe("sure");
	});

	it("doesn't take a short line inside a longer number for the line", () => {
		expect(contactIn("024 988 1234")).toBe("sure");
	});

	it("finds nothing in ordinary words", () => {
		expect(contactIn("I slept 4 hours, then 6, since 2015")).toBe("none");
	});
});
