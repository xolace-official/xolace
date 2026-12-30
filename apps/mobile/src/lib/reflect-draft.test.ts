/**
 * Today says a draft is waiting while Reflect would bring one back. Failure
 * modes: it says so to another account, after 24 hours, or once the words went.
 */
import { act } from "react";
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import {
	clearReflectDraft,
	type Draft,
	usePersistReflectDraft,
} from "./reflect-draft";
import { sendReflectDraft, useDraftWaiting } from "./reflect-send";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

vi.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_1" }) }));
vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));
vi.mock("react-native", () => ({
	AppState: { addEventListener: () => ({ remove: () => undefined }) },
	Platform: { OS: "ios" },
}));

const DAY_MS = 24 * 60 * 60 * 1000;
const NOTHING: Draft = { picks: [], text: "" };
const TEXT: Draft = { picks: [], text: "a long day" };
const PICKS: Draft = { picks: ["hollow"], text: "" };

const today = (userId: string | null = "user_1") =>
	renderHook((id: string | null) => useDraftWaiting(id), userId);
const reflect = (draft: Draft) =>
	renderHook(
		(d: Draft) => usePersistReflectDraft("user_1", d, null, true),
		draft
	);
const leaveWith = (draft: Draft) => reflect(draft).unmount();

beforeEach(async () => {
	vi.useFakeTimers({ now: 1_000_000 });
	await clearReflectDraft();
});
afterEach(() => {
	vi.useRealTimers();
});

describe("a draft waiting on Today", () => {
	it.each([
		["text", TEXT],
		["feeling words", PICKS],
		["both", { ...TEXT, picks: PICKS.picks }],
	])("shows as soon as they leave Reflect with %s", (_, draft) => {
		const card = today();
		expect(card.result()).toBe(false);
		leaveWith(draft);
		expect(card.result()).toBe(true);
	});

	it("is there at the next launch", () => {
		leaveWith(TEXT);
		expect(today().result()).toBe(true);
	});

	it("goes once the words are sent, or deleted in Reflect", async () => {
		const card = today();
		leaveWith(TEXT);
		await act(() => clearReflectDraft());
		expect(card.result()).toBe(false);
		leaveWith(TEXT);
		expect(card.result()).toBe(true);
		leaveWith(NOTHING);
		expect(card.result()).toBe(false);
	});

	it("goes after 24 hours, with Today still open", () => {
		const card = today();
		leaveWith(TEXT);
		act(() => vi.advanceTimersByTime(DAY_MS - 1000));
		expect(card.result()).toBe(true);
		act(() => vi.advanceTimersByTime(1000));
		expect(card.result()).toBe(false);
	});

	/** A send that waits for the connection, until a test ends it. */
	const waiting = () => {
		const { promise, reject, resolve } = Promise.withResolvers<void>();
		let sent = Promise.resolve();
		act(() => {
			sent = sendReflectDraft("user_1", () => promise).catch(() => undefined);
		});
		return {
			fail: () => {
				reject(new Error("no"));
				return act(() => sent);
			},
			land: () => {
				resolve();
				return act(() => sent);
			},
		};
	};

	it("isn't one while it's on its way, and is again if the send fails", async () => {
		const card = today();
		leaveWith(TEXT);
		let send = waiting();
		expect(card.result()).toBe(false);
		await send.fail();
		expect(card.result()).toBe(true);
		send = waiting();
		await send.land();
		expect(card.result()).toBe(false);
	});

	it("is one again if the app is killed with it on its way", async () => {
		leaveWith(TEXT);
		const send = waiting();
		vi.resetModules();
		const next = await import("./reflect-send");
		const card = renderHook(() => next.useDraftWaiting("user_1"), undefined);
		expect(card.result()).toBe(true);
		await send.land();
	});

	it("is only for the account that wrote it", () => {
		leaveWith(TEXT);
		const card = today("user_2");
		expect(card.result()).toBe(false);
		card.rerender("user_1");
		expect(card.result()).toBe(true);
		card.rerender(null);
		expect(card.result()).toBe(false);
	});
});
