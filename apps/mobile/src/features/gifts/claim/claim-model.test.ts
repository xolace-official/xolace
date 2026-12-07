import { describe, expect, it } from "vitest";
import { claimView, enteredCode } from "./claim-model";
import { type ClaimStep, plusMonthStep, stepOf } from "./claim-step";

const CREDITS = { credits: 240, kind: "credits" } as const;
const PLUS = { kind: "plus_month" } as const;

describe("a code as typed (#1025)", () => {
	it("takes any case, spacing or dash", () => {
		expect(enteredCode(" k7qx 29pm ")).toEqual({ code: "K7QX-29PM" });
		expect(enteredCode("K7QX29PM")).toEqual({ code: "K7QX-29PM" });
	});

	it("says what a code looks like when it can't be one", () => {
		for (const typed of ["K7QX", "K7QX-29PM-22", "O0I1-L2PM"]) {
			expect(enteredCode(typed)).toEqual({
				hint: "Gift codes have 8 letters and numbers, like K7QX-29PM.",
			});
		}
		// Nothing typed yet: no hint.
		expect(enteredCode("  ")).toEqual({});
	});
});

const view = (step: ClaimStep, reach = "reachable" as const) =>
	claimView(step, reach);

describe("the claim sheet (#1025)", () => {
	it("shows what the gift gives before it's claimed", () => {
		expect(view({ gift: CREDITS, step: "found" })).toMatchObject({
			primary: { action: "claim", label: "Claim gift" },
			title: "240 credits",
		});
	});

	it("says they're yours once claimed", () => {
		expect(view({ gift: CREDITS, step: "claimed" })).toMatchObject({
			primary: { action: "close", label: "Done" },
			title: "240 credits are yours",
		});
	});

	it("names each refusal clearly", () => {
		const titles = (
			[
				"gift_code_unknown",
				"gift_already_claimed",
				"gift_cancelled",
				"gift_own",
				"rate_limited",
				"from_a_newer_server",
			] as const
		).map((code) => view({ code, step: "refused" }).title);
		expect(titles).toEqual([
			"We can't find that gift",
			"This gift has been claimed",
			"This gift was cancelled",
			"This is a gift you gave",
			"Too many tries for now",
			"This gift can't be claimed",
		]);
		expect(new Set(titles).size).toBe(titles.length);
	});

	it("says claiming needs a connection, and offers nothing to tap", () => {
		for (const step of [
			{ step: "looking" },
			{ gift: CREDITS, step: "found" },
		] as const) {
			expect(claimView(step, "offline")).toMatchObject({
				primary: null,
				title: "Claiming a gift needs a connection",
			});
			expect(claimView(step, "cant_reach").title).toBe(
				"Can't reach Xolace right now"
			);
		}
	});

	it("keeps a claim under way going while the connection drops", () => {
		expect(
			claimView({ gift: CREDITS, step: "claiming" }, "offline")
		).toMatchObject({ busy: true, title: "240 credits" });
	});

	it("loads, then offers to try again when something went wrong", () => {
		expect(view({ step: "looking" })).toMatchObject({ loading: true });
		expect(view({ step: "failed" })).toMatchObject({
			primary: { action: "retry", label: "Try again" },
		});
	});
});

describe("a signed gift on the claim sheet (#1026)", () => {
	const signed = { ...CREDITS, name: "Kofi", note: "Happy birthday, Ama." };

	it("names the giver and shows their note before it's claimed", () => {
		expect(view({ gift: signed, step: "found" })).toMatchObject({
			line: "Kofi gave you credits. Claim them to add them to your purchased credits. They never expire.",
			note: "Happy birthday, Ama.",
			spokenNote: "Their note: Happy birthday, Ama.",
			title: "240 credits",
		});
		expect(
			view({ gift: { kind: "plus_month", name: "Kofi" }, step: "found" })
		).toMatchObject({
			line: "Kofi gave you a month of Xolace+.",
			note: null,
		});
	});

	it("keeps the note on the sheet once claimed", () => {
		expect(view({ gift: signed, step: "claimed" })).toMatchObject({
			note: "Happy birthday, Ama.",
		});
	});

	it("shows a note left unsigned under someone", () => {
		expect(
			view({ gift: { ...CREDITS, note: "Thinking of you" }, step: "found" })
		).toMatchObject({
			line: "Someone gave you credits. Claim them to add them to your purchased credits. They never expire.",
			note: "Thinking of you",
		});
	});

	it("shows no note for a gift without one", () => {
		expect(view({ gift: CREDITS, step: "found" }).note).toBeNull();
		expect(view({ code: "gift_own", step: "refused" }).note).toBeNull();
	});
});

describe("claiming a month of Xolace+ (#1028)", () => {
	const starting: ClaimStep = { gift: PLUS, step: "starting" };

	it("waits while Xolace+ starts, its button busy", () => {
		expect(
			stepOf({ claimed: false, gift: PLUS, ok: true, starting: true })
		).toEqual(starting);
		expect(view(starting)).toMatchObject({
			busy: true,
			line: "Starting your month of Xolace+…",
			primary: { action: "claim", label: "Claim gift" },
			title: "A month of Xolace+",
		});
	});

	it("is theirs once it has started, and offers to try again if it didn't", () => {
		expect(plusMonthStep(starting, "starting")).toEqual(starting);
		expect(plusMonthStep(starting, undefined)).toEqual(starting);
		expect(plusMonthStep(starting, "started")).toEqual({
			gift: PLUS,
			step: "claimed",
		});
		expect(view({ gift: PLUS, step: "claimed" })).toMatchObject({
			line: "It lasts one calendar month from the day it started.",
			title: "Your month of Xolace+ is yours",
		});
		const stalled = plusMonthStep(starting, "not_started");
		expect(stalled).toEqual({ gift: PLUS, step: "stalled" });
		expect(view(stalled)).toMatchObject({
			primary: { action: "claim", label: "Try again" },
			title: "Xolace+ didn't start yet",
		});
		// Only a month being started moves on.
		const found: ClaimStep = { gift: PLUS, step: "found" };
		expect(plusMonthStep(found, "started")).toBe(found);
	});
});

describe("a month of Xolace+ for someone who has it (#1029)", () => {
	it("says before claiming that it will wait for their Xolace+ to end", () => {
		const found = stepOf({
			claimed: false,
			gift: PLUS,
			ok: true,
			waiting: true,
		});
		expect(found).toEqual({ gift: PLUS, step: "found", waits: true });
		expect(view(found)).toMatchObject({
			line: "Someone gave you a month of Xolace+. It starts once the Xolace+ you have now ends, so none of it is lost.",
			primary: { action: "claim", label: "Claim gift" },
		});
	});

	it("says it's theirs and waiting once claimed", () => {
		const waiting = stepOf({
			claimed: true,
			gift: PLUS,
			ok: true,
			waiting: true,
		});
		expect(waiting).toEqual({ gift: PLUS, step: "waiting" });
		expect(view(waiting)).toMatchObject({
			line: "It starts once the Xolace+ you have now ends. Plus & credits shows it waiting.",
			primary: { action: "close", label: "Done" },
			title: "Your month of Xolace+ is waiting",
		});
	});
});
