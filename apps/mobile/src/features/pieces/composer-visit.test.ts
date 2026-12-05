import { beforeEach, describe, expect, it } from "vitest";
import {
	enterComposer,
	firstShort,
	leaveComposer,
	restartVisit,
	visitStarted,
} from "./composer-visit";

beforeEach(() => {
	// Module state: close whatever the last test left open.
	leaveComposer();
	leaveComposer();
});

describe("a visit to the composer (#1011)", () => {
	it("opens with its own entry and is left when nothing started", () => {
		expect(enterComposer("make_tab")).toBe("make_tab");
		expect(leaveComposer()).toBe(true);
	});

	it("isn't left when a piece started from it", () => {
		enterComposer("kindling");
		visitStarted();
		expect(leaveComposer()).toBe(false);
	});

	it("takes Make again's entry when that opens the composer", () => {
		expect(restartVisit("make_again")).toBeNull();
		expect(enterComposer("make_tab")).toBe("make_again");
		leaveComposer();
		expect(enterComposer("make_tab")).toBe("make_tab");
	});

	it("starts afresh in place for words put back while it's open", () => {
		enterComposer("make_tab");
		visitStarted();
		expect(restartVisit("use_these_words")).toBe("use_these_words");
		expect(leaveComposer()).toBe(true);
	});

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
