import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLinkOpener } from "./link-openers";
import {
	dropLinkPrompts,
	mayAskForLink,
	noteLinkAsked,
	noteLinkPromptDue,
} from "./link-prompts";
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
	resetPendingLinksForTest,
	routeKeepingLinks,
	takeNextPendingLink,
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
const mounted = () => "/opened";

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

	it("opens a kind now only while its own host is mounted, and never closes a screen for one that waits", () => {
		setLinkOpener(GIFT, mounted);
		expect(routeKeepingLinks(KINDS, "/other/xyz")).toBe(null);
		expect(takePendingLink(OTHER)).toEqual(link("xyz", "link"));
		expect(routeKeepingLinks(KINDS, "/gift/abc")).toBe("/gift/abc");
		setLinkOpener(GIFT, null);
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

	it("takes kept links of two kinds in kinds order, whichever was kept first", () => {
		setLinkOpener(GIFT, mounted);
		setLinkOpener(OTHER, mounted);
		keepLink(OTHER, "xyz", "paste");
		keepLink(GIFT, "abc", "typed");
		expect(takeNextPendingLink(KINDS, "ios", true)?.kindName).toBe("gift");
		expect(takeNextPendingLink(KINDS, "ios", true)?.kindName).toBe("other");
		expect(takeNextPendingLink(KINDS, "ios", true)).toBe(null);
	});

	it("prompts only once no kept link waits, and only on the landing", () => {
		setLinkOpener(GIFT, mounted);
		noteLinkPromptDue(GIFT);
		keepLink(OTHER, "xyz", "link");
		// Its host isn't up yet: the link they came for still comes before the prompt.
		expect(takeNextPendingLink(KINDS, "ios", true)).toBe(null);
		setLinkOpener(OTHER, mounted);
		expect(takeNextPendingLink(KINDS, "ios", true)).toEqual({
			kindName: "other",
			open: link("xyz", "link"),
		});
		// Further in from the kit they just opened.
		expect(takeNextPendingLink(KINDS, "ios", false)).toBe(null);
		expect(takeNextPendingLink(KINDS, "ios", true)).toEqual({
			kindName: "gift",
			open: { type: "prompt" },
		});
	});

	it("holds a prompt its host can't show yet, and still opens that kind's value", () => {
		setLinkOpener(OTHER, mounted, false);
		noteLinkPromptDue(OTHER);
		expect(takeNextPendingLink(KINDS, "ios", true)).toBe(null);
		setLinkOpener(OTHER, mounted, true);
		expect(takeNextPendingLink(KINDS, "ios", true)?.open).toEqual({
			type: "prompt",
		});
		setLinkOpener(OTHER, mounted, false);
		keepLink(OTHER, "xyz", "link");
		expect(takeNextPendingLink(KINDS, "ios", true)?.open).toEqual(
			link("xyz", "link")
		);
	});

	it("drops every prompt that's due, and no value", () => {
		noteLinkPromptDue(GIFT);
		noteLinkPromptDue(OTHER);
		keepLink(OTHER, "xyz", "link");
		dropLinkPrompts();
		expect(takePendingLink(GIFT)).toBe(null);
		expect(takePendingLink(OTHER)).toEqual(link("xyz", "link"));
		expect(takePendingLink(OTHER)).toBe(null);
	});

	it("may ask for a kind until it was asked for or one came, opened or waiting", () => {
		expect(mayAskForLink(OTHER)).toBe(true);
		noteLinkPromptDue(OTHER);
		noteLinkAsked(OTHER);
		expect(takePendingLink(OTHER)).toBe(null);
		expect(mayAskForLink(OTHER)).toBe(false);
		keepLink(GIFT, "abc", "link");
		expect(mayAskForLink(GIFT)).toBe(false);
		takePendingLink(GIFT);
		expect(mayAskForLink(GIFT)).toBe(false);
	});

	it("skips a kind whose host isn't mounted, keeping its value for later", () => {
		setLinkOpener(OTHER, mounted);
		keepLink(GIFT, "abc", "typed");
		keepLink(OTHER, "xyz", "paste");
		expect(takeNextPendingLink(KINDS, "ios", true)?.kindName).toBe("other");
		expect(takeNextPendingLink(KINDS, "ios", true)).toBe(null);
		setLinkOpener(GIFT, mounted);
		expect(takeNextPendingLink(KINDS, "ios", true)?.kindName).toBe("gift");
	});

	it("skips a kind still waiting for the install referrer on Android", () => {
		setLinkOpener(GIFT, mounted);
		setLinkOpener(OTHER, mounted);
		noteLinkPromptDue(GIFT);
		keepLink(OTHER, "xyz", "paste");
		expect(takeNextPendingLink(KINDS, "android", true)?.kindName).toBe("other");
		expect(takeNextPendingLink(KINDS, "android", true)).toBe(null);
		keepReferrerLink(KINDS, null);
		expect(takeNextPendingLink(KINDS, "android", true)?.kindName).toBe("gift");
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
	it("keeps a gift code from gifts-only data, and its referrer done only for gifts", async () => {
		vi.resetModules();
		const { default: storage } = await import("expo-sqlite/kv-store");
		// Gifts-only bundles also set referrerRead when a newer gift came first,
		// without asking Play, so it can't stand for every kind.
		await storage.setItem(
			"xolace-pending-gift",
			JSON.stringify({
				state: { code: "K7QX-29PM", promptDue: true, referrerRead: true },
				version: 1,
			})
		);
		const links = await import("./pending-links");
		expect(links.awaitsReferrer(GIFT, "android")).toBe(false);
		expect(links.referrerUnread()).toBe(true);
		links.keepReferrerLink(KINDS, "other_xyz");
		expect(links.takePendingLink(GIFT)).toEqual(link("K7QX-29PM", "link"));
		expect(links.takePendingLink(GIFT)).toBe(null);
		expect(links.takePendingLink(OTHER)).toEqual(link("xyz", "referrer"));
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

	it("forgets an opened link on the device too, though async writes can land out of order", async () => {
		vi.resetModules();
		const { default: storage } = await import("expo-sqlite/kv-store");
		const write = storage.setItem.bind(storage);
		vi.useFakeTimers();
		// expo-sqlite's async writes run side by side: worst case, the first is the slowest.
		let takes = 100;
		const setItem = vi
			.spyOn(storage, "setItem")
			.mockImplementation((name, value) => {
				takes -= 10;
				return new Promise((resolve) => {
					setTimeout(() => resolve(write(name, value)), takes);
				});
			});
		const before = await import("./pending-links");
		before.keepLink(OTHER, "xyz", "paste");
		expect(before.takePendingLink(OTHER)).toEqual(link("xyz", "paste"));
		await vi.runAllTimersAsync();
		vi.useRealTimers();
		setItem.mockRestore();
		vi.resetModules();
		const relaunched = await import("./pending-links");
		expect(relaunched.takePendingLink(OTHER)).toBe(null);
	});

	it("remembers after a relaunch that a kind was asked for", async () => {
		// Its own kind: the device still holds what the tests above kept.
		const asked = kind("asked");
		vi.resetModules();
		const before = await import("./link-prompts");
		expect(before.mayAskForLink(asked)).toBe(true);
		before.noteLinkAsked(asked);
		vi.resetModules();
		const relaunched = await import("./link-prompts");
		expect(relaunched.mayAskForLink(asked)).toBe(false);
	});

	it("writes a gift code where a rolled-back bundle reads it", async () => {
		vi.resetModules();
		const { zustandJSONStorage } = await import(
			"@/lib/storage/unified-storage"
		);
		const links = await import("./pending-links");
		const prompts = await import("./link-prompts");
		prompts.noteLinkPromptDue(GIFT);
		links.keepLink(GIFT, "K7QX-29PM", "typed");
		links.keepLink(OTHER, "xyz", "paste");
		const written = JSON.parse(
			zustandJSONStorage.getItem("xolace-pending-gift") ?? ""
		);
		expect(written.version).toBe(1);
		expect(giftsOnlyReader(written.state)).toEqual({
			code: "K7QX-29PM",
			promptDue: true,
			referrerRead: true,
		});
	});
});
