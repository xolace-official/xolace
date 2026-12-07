import { describe, expect, it } from "vitest";
import { type ClaimStep, claimView, enteredCode } from "./claim-model";

const CREDITS = { credits: 240, kind: "credits" } as const;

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
