import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Id } from "@xolace/backend/dataModel";
import { getFunctionName } from "convex/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BackfillRun } from "./backfill-model";
import { testRun } from "./test-run";

const NEWEST = testRun({
	backfillId: "backfill_2" as Id<"memory_backfills">,
	createdAt: Date.UTC(2026, 11, 11, 9),
	sessionsDone: 600,
	state: "running",
	usersDone: 150,
});
const NAMED = testRun({
	backfillId: "backfill_1" as Id<"memory_backfills">,
	scope: "users",
	since: 0,
	state: "counting",
});
const RUNS: BackfillRun[] = [NEWEST, NAMED];

vi.mock("convex/react", () => ({
	useConvexAuth: () => ({ isAuthenticated: true, isLoading: false }),
	useMutation: () => vi.fn(),
	useQuery: (
		ref: Parameters<typeof getFunctionName>[0],
		args: { backfillId?: string } | "skip"
	) => {
		if (getFunctionName(ref).endsWith(":recentBackfills")) {
			return RUNS;
		}
		return args === "skip"
			? undefined
			: RUNS.find((run) => run.backfillId === args.backfillId);
	},
}));

const { MemoryBackfillScreen } = await import("./memory-backfill-screen");

afterEach(cleanup);

const VIEW_NAMED = /View the run planned 10 Dec 2026/;
const STILL_COUNTING = /Still counting/;

const runCard = () => screen.getByRole("region", { name: "Run" });

describe("MemoryBackfillScreen", () => {
	it("lists recent runs with scope, period, progress and estimate", () => {
		render(<MemoryBackfillScreen />);
		const table = within(screen.getByRole("region", { name: "Recent runs" }));
		expect(table.getByText("Everyone active")).toBeTruthy();
		expect(table.getByText("Last 90 days")).toBeTruthy();
		expect(table.getByText("Named users")).toBeTruthy();
		expect(table.getByText("Full history")).toBeTruthy();
		expect(table.getByText("150 of 310")).toBeTruthy();
		expect(table.getByText("$12.40")).toBeTruthy();
		// A run still counting has no estimate yet.
		expect(table.getByText("Counting…")).toBeTruthy();
	});

	it("shows the newest run until staff view another", async () => {
		const user = userEvent.setup();
		render(<MemoryBackfillScreen />);
		expect(within(runCard()).getByText("Running")).toBeTruthy();

		await user.click(screen.getByRole("button", { name: VIEW_NAMED }));
		expect(within(runCard()).getByText(STILL_COUNTING)).toBeTruthy();
	});
});
