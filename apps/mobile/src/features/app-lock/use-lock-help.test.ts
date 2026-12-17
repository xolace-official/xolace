import { act } from "react";
import { describe, expect, it } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import type { AppLockStatus } from "./app-lock-types";
import { useLockHelp } from "./use-lock-help";

const mount = (status: AppLockStatus) =>
	renderHook((s: AppLockStatus) => useLockHelp(s), status);

describe("useLockHelp, following the lock it sits in", () => {
	it("opens and closes on the lock screen", () => {
		const hook = mount("locked");
		act(() => {
			hook.result().needHelp();
		});
		expect(hook.result().readingHelp).toBe(true);
		act(() => {
			hook.result().closeHelp();
		});
		expect(hook.result().readingHelp).toBe(false);
	});

	it("is closed again the first time the next lock renders, after an unlock", () => {
		const hook = mount("locked");
		act(() => {
			hook.result().needHelp();
		});
		hook.rerender("unlocked");
		hook.rerender("locked");
		expect(hook.result().readingHelp).toBe(false);
	});

	it("is closed for the next account after a sign-out while reading help", () => {
		const hook = mount("locked");
		act(() => {
			hook.result().needHelp();
		});
		hook.rerender("loading");
		expect(hook.result().readingHelp).toBe(false);
		hook.rerender("locked");
		expect(hook.result().readingHelp).toBe(false);
	});

	it("stays open while the app stays locked", () => {
		const hook = mount("locked");
		act(() => {
			hook.result().needHelp();
		});
		hook.rerender("locked");
		expect(hook.result().readingHelp).toBe(true);
	});
});
