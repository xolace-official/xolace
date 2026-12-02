import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { UsageRow } from "./types";
import { UsageTable } from "./usage-table";

afterEach(cleanup);

const row = (r: Partial<UsageRow> & Pick<UsageRow, "month" | "tier">) => ({
	estimatedCostUsd: 0,
	minutes: 0,
	seconds: 0,
	talks: 0,
	unchargedTalks: 0,
	...r,
});

const ROWS: UsageRow[] = [
	row({ month: "2026-11", tier: "free" }),
	row({
		estimatedCostUsd: 0.2,
		minutes: 1.5,
		month: "2026-11",
		seconds: 90,
		talks: 1,
		tier: "plus",
	}),
	row({
		estimatedCostUsd: 0.6,
		minutes: 5,
		month: "2026-10",
		seconds: 300,
		talks: 2,
		tier: "free",
		unchargedTalks: 1,
	}),
	row({
		estimatedCostUsd: 1234.5,
		minutes: 12_000.25,
		month: "2026-10",
		seconds: 720_015,
		talks: 1,
		tier: "plus",
	}),
];

const cells = () =>
	screen
		.getAllByRole("row")
		.slice(1)
		.map((r) =>
			[...r.querySelectorAll("td, th")].map((c) => c.textContent?.trim())
		);

describe("UsageTable", () => {
	it("shows each month by tier: talks, those under 10 s, talk minutes and estimated cost", () => {
		render(<UsageTable rows={ROWS} />);
		expect(cells()).toEqual([
			["Nov 2026", "Free", "0", "0", "0", "$0.00"],
			["", "Xolace+", "1", "0", "1.5", "$0.20"],
			["", "Total", "1", "0", "1.5", "$0.20"],
			["Oct 2026", "Free", "2", "1", "5", "$0.60"],
			["", "Xolace+", "1", "0", "12,000.3", "$1,234.50"],
			["", "Total", "3", "1", "12,005.3", "$1,235.10"],
		]);
	});
});
