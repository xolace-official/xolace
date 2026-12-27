import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { MINUTE_MS, useQueryNow } from "./use-query-now";

const app = vi.hoisted(() => ({
	currentState: "active",
	heard: undefined as ((state: string) => void) | undefined,
}));
vi.mock("react-native", () => ({
	AppState: Object.assign(app, {
		addEventListener: (_: string, heard: (state: string) => void) => {
			app.heard = heard;
			return { remove: () => undefined };
		},
	}),
}));

const NOON = Date.UTC(2026, 11, 10, 12);

beforeEach(() => {
	vi.useFakeTimers({ now: NOON });
});
afterEach(() => {
	vi.useRealTimers();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

it("moves each minute, but not in the background, where iOS runs timers while audio plays", () => {
	const { result, unmount } = renderHook(useQueryNow, MINUTE_MS);
	pass(MINUTE_MS + 1000);
	expect(result()).toBe(NOON + MINUTE_MS);

	app.currentState = "background";
	pass(10 * MINUTE_MS);
	expect(result()).toBe(NOON + MINUTE_MS);

	app.currentState = "active";
	act(() => app.heard?.("active"));
	expect(result()).toBe(NOON + 11 * MINUTE_MS);
	unmount();
});
