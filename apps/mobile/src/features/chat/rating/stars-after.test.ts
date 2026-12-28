import { expect, it } from "vitest";
import { starsAfter } from "./stars-after";

it.each([
	["increment", undefined, 1],
	["increment", 1, 2],
	["increment", 5, 5],
	["decrement", 4, 3],
	["decrement", 1, 1],
	["decrement", undefined, undefined],
	["activate", 3, undefined],
])("%s from %s stars", (action, stars, after) => {
	expect(starsAfter(action, stars)).toBe(after);
});
