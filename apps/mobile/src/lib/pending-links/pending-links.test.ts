import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	type LinkKind,
	type LinkOrigin,
	referrerValue,
} from "./pending-link-model";
import {
	awaitsReferrer,
	keepLink,
	keepReferrerLink,
	noteLinkOpened,
	noteLinkPromptDue,
	resetPendingLinksForTest,
	routeKeepingLinks,
	setCanOpen,
	takePendingLink,
} from "./pending-links";

const kind = (name: string): LinkKind => ({
	fromLink: (path) => new RegExp(`^/${name}/(\\w+)$`).exec(path)?.[1],
	fromReferrer: (referrer) => referrerValue(referrer, name),
	name,
	openPath: (value) => `/${name}/${value}`,
});
const GIFT = kind("gift");
const OTHER = kind("other");
const KINDS = [GIFT, OTHER];

/** A kept value handed over, with where it came from. */
const link = (value: string, origin: LinkOrigin) => ({
	origin,
	type: "link",
	value,
});

describe("pending links of two kinds", () => {
	beforeEach(() => resetPendingLinksForTest());

	it("keeps each kind's value apart, and hands each over to its own host", () => {
		routeKeepingLinks(KINDS, "/gift/abc");
		routeKeepingLinks(KINDS, "/other/xyz");
		expect(takePendingLink(OTHER)).toEqual(link("xyz", "link"));
		expect(takePendingLink(GIFT)).toEqual(link("abc", "link"));
		expect(takePendingLink(GIFT)).toBe(null);
	});

	it("opens a kind now only while its own host is mounted", () => {
		setCanOpen(GIFT, true);
		expect(routeKeepingLinks(KINDS, "/other/xyz")).toBe("/");
		expect(routeKeepingLinks(KINDS, "/gift/abc")).toBe("/gift/abc");
		setCanOpen(GIFT, false);
		expect(routeKeepingLinks(KINDS, "/gift/abc")).toBe("/");
	});

	it("a kind's prompt, opened link or kept value leaves the other kind's alone", () => {
		noteLinkPromptDue(GIFT);
		keepLink(OTHER, "xyz", "paste");
		noteLinkOpened(GIFT);
		expect(takePendingLink(GIFT)).toBe(null);
		expect(takePendingLink(OTHER)).toEqual(link("xyz", "paste"));
	});

	it("reads the install referrer once for every kind, keeping the kind it carries", () => {
		expect(awaitsReferrer(OTHER, "android")).toBe(true);
		keepReferrerLink(KINDS, "utm_content=other_xyz");
		expect(awaitsReferrer(OTHER, "android")).toBe(false);
		keepReferrerLink(KINDS, "gift_abc");
		expect(takePendingLink(GIFT)).toBe(null);
		expect(takePendingLink(OTHER)).toEqual(link("xyz", "referrer"));
	});

	it("a newer value drops only its own kind's referrer value", () => {
		routeKeepingLinks(KINDS, "/gift/abc");
		expect(awaitsReferrer(GIFT, "android")).toBe(false);
		expect(awaitsReferrer(OTHER, "android")).toBe(true);
		keepReferrerLink(KINDS, "other_xyz");
		expect(takePendingLink(OTHER)).toEqual(link("xyz", "referrer"));
		expect(takePendingLink(GIFT)).toEqual(link("abc", "link"));
	});

	it("a typed value of the kind the referrer carries drops the referrer's", () => {
		keepLink(OTHER, "typed", "typed");
		keepReferrerLink(KINDS, "other_xyz");
		expect(takePendingLink(OTHER)).toEqual(link("typed", "typed"));
		expect(awaitsReferrer(GIFT, "android")).toBe(false);
	});
});

/** How bundles from before link kinds read the store (their `validStored`). */
const giftsOnlyReader = (stored: Record<string, unknown>) => ({
	code: typeof stored.code === "string" ? stored.code : null,
	promptDue: stored.promptDue === true,
	referrerRead: stored.referrerRead === true,
});

describe("what a device stored before link kinds", () => {
	it("keeps a gift code and the referrer read from gifts-only data", async () => {
		vi.resetModules();
		const { default: storage } = await import("expo-sqlite/kv-store");
		await storage.setItem(
			"xolace-pending-gift",
			JSON.stringify({
				state: { code: "K7QX-29PM", promptDue: true, referrerRead: true },
				version: 1,
			})
		);
		const links = await import("./pending-links");
		expect(links.awaitsReferrer(GIFT, "android")).toBe(false);
		expect(links.takePendingLink(GIFT)).toEqual(link("K7QX-29PM", "link"));
		expect(links.takePendingLink(GIFT)).toBe(null);
	});

	it("a gifts-only install that hadn't read the referrer still reads it", async () => {
		vi.resetModules();
		const { default: storage } = await import("expo-sqlite/kv-store");
		await storage.setItem(
			"xolace-pending-gift",
			JSON.stringify({
				state: { code: null, promptDue: true, referrerRead: false },
				version: 1,
			})
		);
		const links = await import("./pending-links");
		expect(links.awaitsReferrer(GIFT, "android")).toBe(true);
		expect(links.takePendingLink(GIFT)).toEqual({ type: "prompt" });
	});

	it("writes a gift code where a rolled-back bundle reads it", async () => {
		vi.resetModules();
		const { default: storage } = await import("expo-sqlite/kv-store");
		const links = await import("./pending-links");
		links.noteLinkPromptDue(GIFT);
		links.keepLink(GIFT, "K7QX-29PM", "typed");
		links.keepLink(OTHER, "xyz", "paste");
		const written = JSON.parse(
			storage.getItemSync("xolace-pending-gift") ?? ""
		);
		expect(written.version).toBe(1);
		expect(giftsOnlyReader(written.state)).toEqual({
			code: "K7QX-29PM",
			promptDue: true,
			referrerRead: true,
		});
	});
});
