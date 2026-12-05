import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PieceUsageView } from "./piece-usage-view";
import type { FailureDay, PieceDay, PieceUsage, RefusalDay } from "./types";

afterEach(cleanup);

const THIRTY_DAYS = /Last 30 days: 3 pieces/;

const made = (r: Partial<PieceDay> & Pick<PieceDay, "day" | "tier">) => ({
	credits: 0,
	estimatedCostUsd: 0,
	minutesMade: 0,
	pieces: 0,
	requestedMinutes: 0,
	...r,
});
const failed = (day: string, r: Partial<FailureDay> = {}): FailureDay => ({
	day,
	provider: 0,
	storage: 0,
	swept: 0,
	timeout: 0,
	...r,
});
const refused = (day: string, r: Partial<RefusalDay> = {}): RefusalDay => ({
	content: 0,
	crisis: 0,
	day,
	harmful: 0,
	names: 0,
	unavailable: 0,
	...r,
});

const USAGE: PieceUsage = {
	days: [
		made({
			credits: 100,
			day: "2026-10-21",
			estimatedCostUsd: 0.15,
			minutesMade: 1,
			pieces: 1,
			requestedMinutes: 1,
			tier: "free",
		}),
		made({
			credits: 350,
			day: "2026-10-21",
			estimatedCostUsd: 0.6,
			minutesMade: 3.5,
			pieces: 2,
			requestedMinutes: 4,
			tier: "plus",
		}),
		made({ day: "2026-10-20", tier: "free" }),
		made({ day: "2026-10-20", tier: "plus" }),
	],
	failures: [
		failed("2026-10-21", { provider: 2, swept: 1 }),
		failed("2026-10-20"),
	],
	month: {
		ceilingMinutes: 1000,
		minutes: 842.5,
		month: "2026-10",
		planMinutes: 1100,
	},
	refusals: [
		refused("2026-10-21"),
		refused("2026-10-20", { crisis: 1, names: 3 }),
	],
};

const section = (name: string) => screen.getByRole("region", { name });
const cells = (region: HTMLElement) =>
	within(region)
		.getAllByRole("row")
		.slice(1)
		.map((r) =>
			[...r.querySelectorAll("td")].map((c) => c.textContent?.trim())
		);

describe("PieceUsageView", () => {
	it("shows the month so far against the ceiling", () => {
		render(<PieceUsageView usage={USAGE} />);
		expect(screen.getByText("842.5 of 1,000 minutes (84%)")).toBeTruthy();
		expect(screen.getByText("Oct 2026 so far (UTC)")).toBeTruthy();
	});

	it("shows each day's pieces by tier with a total, and a day with none as one row", () => {
		render(<PieceUsageView usage={USAGE} />);
		expect(cells(section("Pieces made"))).toEqual([
			["21 Oct 2026", "Free", "1", "1", "100 credits · 1 talk minute", "$0.15"],
			["", "Xolace+", "2", "3.5", "350 credits · 5 talk minutes", "$0.60"],
			["", "Total", "3", "4.5", "450 credits · 7 talk minutes", "$0.75"],
			["20 Oct 2026", "Nothing made"],
		]);
		expect(screen.getByText(THIRTY_DAYS)).toBeTruthy();
	});

	it("shows failures and refusals by kind, only on days that had any", () => {
		render(<PieceUsageView usage={USAGE} />);
		expect(cells(section("Failures"))).toEqual([
			["21 Oct 2026", "2", "0", "0", "1", "3"],
		]);
		expect(cells(section("Refusals"))).toEqual([
			["20 Oct 2026", "1", "0", "3", "0", "0", "4"],
		]);
		const heads = within(section("Refusals"))
			.getAllByRole("columnheader")
			.map((h) => h.textContent);
		expect(heads).toEqual([
			"Day (UTC)",
			"Crisis",
			"Xolace content",
			"ElevenLabs name/lyrics",
			"ElevenLabs harmful",
			"Check unavailable",
			"Total",
		]);
	});

	it("says when nothing failed or was turned away", () => {
		render(
			<PieceUsageView
				usage={{
					...USAGE,
					failures: [failed("2026-10-21")],
					refusals: [refused("2026-10-21")],
				}}
			/>
		);
		expect(
			screen.getByText("No pieces failed in the last 30 days.")
		).toBeTruthy();
		expect(
			screen.getByText("No words were turned away in the last 30 days.")
		).toBeTruthy();
	});
});
