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
	resetPendingLinksForTest,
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
