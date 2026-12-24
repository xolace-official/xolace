import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Id } from "@xolace/backend/dataModel";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WatchKind, WatchRow } from "./watch-model";
import { WatchScreen } from "./watch-screen";

// What can go wrong (#1255): a crisis row that leads anywhere but the kit, or
// gives an exact time; an empty list that reads as if nothing was checked; rows
// past the first page nobody can reach.

const server = vi.hoisted(() => ({
	loadMore: vi.fn(),
	rows: {} as Record<string, unknown[]>,
	status: "Exhausted",
}));
vi.mock("convex/react", () => ({
	useConvexAuth: () => ({ isAuthenticated: true }),
	usePaginatedQuery: (_: unknown, { kind }: { kind: WatchKind }) => ({
		loadMore: server.loadMore,
		results: server.rows[kind] ?? [],
		status: server.status,
	}),
}));

afterEach(() => {
	cleanup();
	server.loadMore.mockClear();
	server.rows = {};
	server.status = "Exhausted";
});

const KIT = { kitId: "k1" as Id<"kits">, name: "Exam night" };
const CRISIS = {
	...KIT,
	cases: 1,
	crisisFirst: false,
	gap: "under_6h",
	item: "Cold water",
	kind: "crisis",
	moment: "solo_path",
	week: Date.UTC(2026, 11, 14),
} satisfies WatchRow;

function show(rows: { [K in WatchKind]?: WatchRow[] }) {
	server.rows = rows;
	render(<WatchScreen />);
}

const section = (name: string) => within(screen.getByRole("region", { name }));

describe("Watch", () => {
	it("says which item, what moment and roughly how long, and links to the kit alone", () => {
		show({ crisis: [CRISIS] });
		const crises = section("A crisis near an offer");
		expect(crises.getByText("Cold water")).toBeTruthy();
		expect(crises.getByText("After a session")).toBeTruthy();
		expect(crises.getByText("Under 6 hours after the offer")).toBeTruthy();
		expect(crises.getByText("Week of 14 Dec 2026")).toBeTruthy();
		expect(
			crises.getAllByRole("link").map((link) => link.getAttribute("href"))
		).toEqual(["/kits/k1"]);
	});

	it("marks an offer made after a crisis, which the rules should have held back", () => {
		show({ crisis: [{ ...CRISIS, crisisFirst: true, gap: "6_to_24h" }] });
		expect(screen.getByText("6 to 24 hours before the offer")).toBeTruthy();
		expect(screen.getByText("Offered after a crisis")).toBeTruthy();
	});

	it("shows how many felt worse, a report by its case, and why content was banned", () => {
		show({
			banned: [
				{
					...KIT,
					at: Date.UTC(2026, 11, 20),
					kind: "banned",
					reason: "illegal",
					shelf: "taken_down",
				},
			],
			heavier: [
				{
					...KIT,
					day: Date.UTC(2026, 11, 20),
					item: undefined,
					kind: "heavier",
					people: 4,
					shelf: "listed",
				},
			],
			report: [
				{
					...KIT,
					at: Date.UTC(2026, 11, 20),
					caseId: "c1" as Id<"kit_report_cases">,
					kind: "report",
					shelf: "delisted",
				},
			],
		});
		const heavier = section("Felt worse after");
		expect(heavier.getByText("4")).toBeTruthy();
		expect(heavier.getByText("An item you can't read")).toBeTruthy();
		expect(heavier.getByText("On the shelf")).toBeTruthy();
		expect(
			section("Reports upheld")
				.getByRole("link", { name: "Exam night" })
				.getAttribute("href")
		).toBe("/kits/reports/c1");
		expect(
			section("Banned content on the shelf").getByText("against the law", {
				exact: false,
			})
		).toBeTruthy();
	});

	it("says so when nothing is flagged, and loads more when there is more", async () => {
		show({});
		expect(screen.getAllByText("Nothing flagged.")).toHaveLength(4);
		cleanup();

		server.status = "CanLoadMore";
		show({ crisis: [CRISIS] });
		expect(screen.queryByText("Nothing flagged.")).toBeNull();
		await userEvent.click(
			section("A crisis near an offer").getByRole("button", {
				name: "Load more",
			})
		);
		expect(server.loadMore).toHaveBeenCalledOnce();
	});
});
