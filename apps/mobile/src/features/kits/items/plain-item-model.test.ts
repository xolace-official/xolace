import { describe, expect, it } from "vitest";
import {
	FILLED_CONTACTS,
	GONE_KIT,
	INSTALLED,
	INSTALLED_FILLED,
	INSTALLED_PERSON,
	TEAM_KIT,
	XOLACER_KIT,
} from "../dev/fixtures";
import {
	contactName,
	offersDidIt,
	plainActionOf,
	reachableNumber,
	reachOutUrl,
	stepMinutes,
	TIMER_CHOICES,
} from "./plain-item-model";

const [exercise, timer, vent, reachOut] = TEAM_KIT.items;

describe("a plain item's action on their copy", () => {
	it("is nothing before the kit is added", () => {
		expect(plainActionOf(timer, null, {})).toBeNull();
		expect(plainActionOf(reachOut, null, {})).toBeNull();
	});

	it("runs the timer for the maker's minutes until they set their own", () => {
		expect(plainActionOf(timer, INSTALLED, {})).toEqual({
			kind: "timer",
			minutes: 10,
		});
		expect(plainActionOf(timer, INSTALLED_FILLED, {})).toEqual({
			kind: "timer",
			minutes: 25,
		});
	});

	it("leaves an unfilled slot working, with no one in it", () => {
		expect(plainActionOf(reachOut, INSTALLED, {})).toEqual({
			fill: null,
			kind: "reach_out",
			slot: "A friend on your course",
		});
	});

	it("names one of their people the server holds", () => {
		expect(plainActionOf(reachOut, INSTALLED_PERSON, {})).toMatchObject({
			fill: { kind: "person", name: "Ama" },
		});
	});

	it("goes through to the contact this phone keeps for the slot", () => {
		expect(
			plainActionOf(reachOut, INSTALLED_FILLED, FILLED_CONTACTS)
		).toMatchObject({
			fill: { kind: "contact", name: "Kofi (test)", number: "+233200000000" },
		});
	});

	it("reads a slot filled on another phone as unfilled, ready to fill again", () => {
		expect(plainActionOf(reachOut, INSTALLED_FILLED, {})).toMatchObject({
			fill: null,
		});
	});

	it("is nothing for items that open content", () => {
		expect(plainActionOf(exercise, INSTALLED, {})).toBeNull();
		expect(plainActionOf(vent, INSTALLED, {})).toBeNull();
	});
});

describe("I did it", () => {
	it("is offered on any item drawn plain, once the kit is theirs", () => {
		expect(offersDidIt(timer, INSTALLED)).toBe(true);
		expect(offersDidIt(reachOut, INSTALLED)).toBe(true);
		expect(offersDidIt(GONE_KIT.items[0], INSTALLED)).toBe(true);
		const [unknownKind] = XOLACER_KIT.items;
		expect(
			offersDidIt(unknownKind, {
				...INSTALLED,
				tools: [
					{ itemKey: unknownKind.itemKey, toolId: INSTALLED.tools[0].toolId },
				],
			})
		).toBe(true);
	});

	it("is not offered on content items or before adding", () => {
		expect(offersDidIt(exercise, INSTALLED)).toBe(false);
		expect(offersDidIt(vent, INSTALLED)).toBe(false);
		expect(offersDidIt(timer, null)).toBe(false);
	});
});

describe("setting the timer's minutes", () => {
	it("offers whole minutes from 1 to 120", () => {
		expect(TIMER_CHOICES[0]).toBe(1);
		expect(TIMER_CHOICES.at(-1)).toBe(120);
	});

	it("steps to the next choice, from minutes between choices too", () => {
		expect(stepMinutes(10, 1)).toBe(15);
		expect(stepMinutes(10, -1)).toBe(5);
		expect(stepMinutes(12, 1)).toBe(15);
		expect(stepMinutes(12, -1)).toBe(10);
		expect(stepMinutes(120, 1)).toBe(120);
		expect(stepMinutes(1, -1)).toBe(1);
	});
});

describe("reaching the person", () => {
	it("picks a mobile number first, else the first one with digits", () => {
		expect(
			reachableNumber([
				{ label: "home", number: "0302 000 000" },
				{ label: "mobile", number: " +233 20 000 0000 " },
			])
		).toBe("+233 20 000 0000");
		expect(reachableNumber([{ label: "work", number: "0302" }])).toBe("0302");
		expect(reachableNumber([{ label: "mobile", number: "  " }])).toBeNull();
		expect(reachableNumber(undefined)).toBeNull();
	});

	it("names a picked contact from their parts when the picker gives no name", () => {
		expect(contactName({ name: "Ama Mensah" }, "020")).toBe("Ama Mensah");
		expect(contactName({ firstName: "Kofi", lastName: "Test" }, "020")).toBe(
			"Kofi Test"
		);
		expect(contactName({ firstName: " Kofi " }, "020")).toBe("Kofi");
		expect(contactName({ company: "Campus line" }, "020")).toBe("Campus line");
		expect(contactName({}, "+233 20 000 0000")).toBe("+233 20 000 0000");
	});

	it("calls or messages the number, or opens Messages for one of their people", () => {
		expect(reachOutUrl("call", "+233 (20) 000-0000")).toBe("tel:+233200000000");
		expect(reachOutUrl("message", "+233200000000")).toBe("sms:+233200000000");
		expect(reachOutUrl("message")).toBe("sms:");
	});
});
