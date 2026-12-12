import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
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
const STILL_COUNTING = /Still counting/;
const STILL_FINDING = /Still finding users/;
const NOTHING_TO_READ = /Nothing to read/;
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

	it.each<[BackfillState, RegExp]>([
		["finding", STILL_FINDING],
		["counting", STILL_COUNTING],
	])("says a %s run isn't counted yet, with no estimate", (state, says) => {
		render(<RunDetail run={testRun({ sessions: 40, state, users: 3 })} />);
		expect(screen.getByText(says)).toBeTruthy();
		expect(screen.queryByText("$12.40")).toBeNull();
	});

	it("won't start a ready run that found nothing to read", () => {
		render(<RunDetail run={testRun({ calls: 0, sessions: 0, users: 0 })} />);
		expect(screen.getByText(NOTHING_TO_READ)).toBeTruthy();
		expect(enabled(START)).toBe(false);
	});

	it("shows progress, skipped users and the estimate", () => {
		render(
			<RunDetail
				run={testRun({
					sessionsDone: 600,
					state: "running",
					usersDone: 150,
					usersSkipped: 2,
				})}
			/>
		);
		expect(screen.getByText("150 of 310 users")).toBeTruthy();
		expect(screen.getByText("600 of 1,240 sessions")).toBeTruthy();
		expect(screen.getByText("2 users skipped")).toBeTruthy();
		expect(screen.getByText("$12.40 · 3,100 calls")).toBeTruthy();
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

	it("pauses a running run", async () => {
		const user = userEvent.setup();
		render(<RunDetail run={testRun({ state: "running" })} />);
		await user.click(screen.getByRole("button", { name: PAUSE }));
		expect(mutations.pauseBackfill).toHaveBeenCalledExactlyOnceWith(
			BACKFILL_ID
		);
	});

	it("shows a stalled run's error, and resumes it with or without its stuck user", async () => {
		const user = userEvent.setup();
		render(
			<RunDetail
				run={testRun({ lastError: "Haiku timed out", state: "stalled" })}
			/>
		);
		expect(screen.getByText("Haiku timed out")).toBeTruthy();

		await user.click(screen.getByRole("button", { name: RESUME }));
		expect(mutations.resumeBackfill).toHaveBeenLastCalledWith(BACKFILL_ID);

		await user.click(screen.getByRole("button", { name: SKIP }));
		expect(mutations.resumeBackfill).toHaveBeenLastCalledWith({
			...BACKFILL_ID,
			skipUser: true,
		});
	});

	it("shows a refusal in plain words, with its code", async () => {
		mutations.resumeBackfill.mockRejectedValueOnce(
			new ConvexError({
				code: "backfill_running",
				message: "Another backfill is running: pause it first.",
			})
		);
		const user = userEvent.setup();
		render(<RunDetail run={testRun({ state: "paused" })} />);
		await user.click(screen.getByRole("button", { name: RESUME }));

		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toContain(
			"Another run is already running, and only one runs at a time."
		);
		expect(alert.textContent).toContain("backfill_running");
		expect(enabled(RESUME)).toBe(true);
	});
});
