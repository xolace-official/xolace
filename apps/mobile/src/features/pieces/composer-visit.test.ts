import { beforeEach, describe, expect, it } from "vitest";
import { enterComposer, firstShort, leaveComposer } from "./composer-visit";

beforeEach(() => {
	// Module state: close whatever the last test left open.
	leaveComposer();
	leaveComposer();
});

describe("a visit to the composer (#1011)", () => {
	it("is short of credits once a visit, with its entry", () => {
		enterComposer("kindling");
		expect(firstShort()).toBe("kindling");
		expect(firstShort()).toBeNull();
		leaveComposer();
		expect(firstShort()).toBeNull();
		enterComposer("make_tab");
		expect(firstShort()).toBe("make_tab");
	});
});
