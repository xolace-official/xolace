import { describe, expect, it } from "vitest";
import {
	modeLabel,
	notificationsLabel,
	plusCard,
	signInOf,
	toneLabel,
	type UpdateStatus,
	updateRow,
	versionLabel,
} from "@/features/settings/home/home-model";

const IDLE: UpdateStatus = {
	available: false,
	checking: false,
	downloading: false,
	enabled: true,
	pending: false,
	result: null,
};

describe("row values", () => {
	it("names the mode, the tone and the notifications", () => {
		expect(modeLabel("system")).toBe("System");
		expect(modeLabel("dark")).toBe("Dark");
		expect(toneLabel("gentle")).toBe("Gentle");
		expect(toneLabel(undefined)).toBeUndefined();
		expect(notificationsLabel(true)).toBe("On");
		expect(notificationsLabel(false)).toBe("Off");
		expect(notificationsLabel(undefined)).toBeUndefined();
	});

	it("reads the sign-in from the first provider, else email", () => {
		expect(signInOf(["oauth_apple"])).toBe("apple");
		expect(signInOf(["oauth_google", "oauth_apple"])).toBe("google");
		expect(signInOf([])).toBe("email");
	});
});

describe("plusCard", () => {
	const DEC_1 = "2026-12-01";

	it("while Xolace+ loads: neither the offer nor the minutes, and a tap does nothing", () => {
		expect(plusCard("loading", undefined)).toEqual({
			a11y: "Xolace+",
			kind: "loading",
			opensPaywall: false,
		});
		expect(plusCard("loading", { refillsOn: DEC_1, talkMinutes: 5 }).kind).toBe(
			"loading"
		);
	});

	it("free: the offer and the credits, and a tap opens the paywall", () => {
		const card = plusCard("free", { refillsOn: DEC_1, talkMinutes: 5 });
		expect(card).toMatchObject({
			kind: "free",
			line: "≈ 5 talk minutes · refills 1 Dec",
			opensPaywall: true,
		});
		expect(card.a11y).toBe(
			"Xolace+. Talk it through out loud, keep the quotes that land, and more themes. About 5 talk minutes, refills 1 December. See Xolace+."
		);
	});

	it("Plus: the credits and the refill date, and the card never opens the paywall", () => {
		const card = plusCard("plus", { refillsOn: DEC_1, talkMinutes: 40 });
		expect(card).toEqual({
			a11y: "Xolace+, active. About 40 talk minutes, refills 1 December.",
			kind: "plus",
			line: "≈ 40 talk minutes · refills 1 Dec",
			opensPaywall: false,
		});
	});

	it("while the credits load: no line, never an empty or locked state", () => {
		expect(plusCard("plus", undefined)).toEqual({
			a11y: "Xolace+, active.",
			kind: "plus",
			line: null,
			opensPaywall: false,
		});
		expect(plusCard("free", undefined)).toMatchObject({
			kind: "free",
			line: null,
			opensPaywall: true,
		});
		expect(plusCard("free", undefined).a11y).toBe(
			"Xolace+. Talk it through out loud, keep the quotes that land, and more themes. See Xolace+."
		);
	});

	it("while a talk's charge settles: no line, never zero minutes (#974 review)", () => {
		const settling = { refillsOn: DEC_1, settling: true, talkMinutes: 0 };
		expect(plusCard("free", settling)).toMatchObject({
			a11y: plusCard("free", undefined).a11y,
			line: null,
		});
		expect(plusCard("plus", settling)).toMatchObject({ line: null });
		expect(
			plusCard("plus", { ...settling, settling: false, talkMinutes: 3 })
		).toMatchObject({ line: expect.stringContaining("3 talk minutes") });
	});

	it("says one minute, and names the refill month", () => {
		expect(
			plusCard("plus", { refillsOn: "2027-01-01", talkMinutes: 1 })
		).toMatchObject({
			a11y: "Xolace+, active. About 1 talk minute, refills 1 January.",
			line: "≈ 1 talk minute · refills 1 Jan",
		});
	});
});

describe("updateRow", () => {
	it("is off in dev clients", () => {
		expect(updateRow({ ...IDLE, enabled: false }).value).toBe("Off in dev");
	});

	it("walks checking, available, pending, and the result", () => {
		expect(updateRow(IDLE)).toEqual({ label: "Check for updates", value: "" });
		expect(updateRow({ ...IDLE, checking: true }).value).toBe("Checking…");
		expect(updateRow({ ...IDLE, downloading: true }).value).toBe(
			"Downloading…"
		);
		expect(updateRow({ ...IDLE, available: true }).value).toBe("Available");
		expect(updateRow({ ...IDLE, pending: true })).toEqual({
			label: "Update ready",
			value: "Reopen to apply",
		});
		expect(updateRow({ ...IDLE, result: "up-to-date" }).value).toBe(
			"Up to date"
		);
		expect(updateRow({ ...IDLE, result: "failed" }).value).toBe(
			"Couldn't check"
		);
	});
});

describe("versionLabel", () => {
	it("joins version, update date and a non-production channel", () => {
		expect(
			versionLabel({
				channel: "preview",
				updateDate: "Nov 8, 2026",
				version: "1.16.0",
			})
		).toBe("Version 1.16.0 · Update Nov 8, 2026 · preview");
		expect(
			versionLabel({
				channel: "production",
				updateDate: null,
				version: "1.16.0",
			})
		).toBe("Version 1.16.0");
	});
});
