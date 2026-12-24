import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName } from "convex/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BackfillState } from "./backfill-model";
import { RunDetail } from "./run-detail";
import { testRun } from "./test-run";

const mutations = vi.hoisted(() => ({
	pauseBackfill: vi.fn(async (_: unknown) => null),
	resumeBackfill: vi.fn(async (_: unknown) => null),
	startBackfill: vi.fn(async (_: unknown) => null),
}));

vi.mock("convex/react", () => ({
	useMutation: (ref: Parameters<typeof getFunctionName>[0]) => {
		const name = getFunctionName(ref).split(":")[1] as keyof typeof mutations;
		return mutations[name];
	},
}));

afterEach(() => {
	cleanup();
	for (const mutation of Object.values(mutations)) {
		mutation.mockClear();
	}
});

const START = "Start…";
const PAUSE = "Pause";
const RESUME = "Resume";
const SKIP = "Skip the failing user and resume";
const REAL_MONEY = /spends real money/;
const BACKFILL_ID = { backfillId: "backfill_1" };

const button = (name: string) => screen.queryByRole("button", { name });
const enabled = (name: string) =>
	button(name)?.hasAttribute("disabled") === false;

describe("RunDetail", () => {
	it.each<[BackfillState, string[]]>([
		["finding", []],
		["counting", []],
		["ready", [START]],
		["running", [PAUSE]],
		["paused", [RESUME]],
		["stalled", [RESUME, SKIP]],
		["done", []],
	])("a %s run enables only %j", (state, expected) => {
		render(<RunDetail run={testRun({ lastError: "boom", state })} />);
		const all = [START, PAUSE, RESUME, SKIP];
		expect(all.filter(enabled)).toEqual(expected);
		// Start, Pause and Resume always show, disabled when they don't apply.
		for (const name of [START, PAUSE, RESUME]) {
			expect(button(name)).toBeTruthy();
		}
	});

	it("starts only after a confirm that states the sessions, calls and cost", async () => {
		const user = userEvent.setup();
		render(<RunDetail run={testRun()} />);

		await user.click(screen.getByRole("button", { name: START }));
		const dialog = await screen.findByRole("alertdialog");
		const text = dialog.textContent ?? "";
		expect(text).toContain("1,240 sessions");
		expect(text).toContain("310 users");
		expect(text).toContain("3,100 calls");
		expect(text).toContain("$12.40");
		expect(text).toMatch(REAL_MONEY);
		expect(mutations.startBackfill).not.toHaveBeenCalled();

		await user.click(
			within(dialog).getByRole("button", { name: "Start and spend" })
		);
		expect(mutations.startBackfill).toHaveBeenCalledExactlyOnceWith(
			BACKFILL_ID
		);
	});

	it("doesn't start when the confirm is cancelled", async () => {
		const user = userEvent.setup();
		render(<RunDetail run={testRun()} />);
		await user.click(screen.getByRole("button", { name: START }));
		await user.click(await screen.findByRole("button", { name: "Not now" }));
		expect(mutations.startBackfill).not.toHaveBeenCalled();
	});
});
