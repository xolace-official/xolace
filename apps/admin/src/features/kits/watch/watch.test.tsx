import { cleanup, render, screen, within } from "@testing-library/react";
import type { Id } from "@xolace/backend/dataModel";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WatchKind, WatchRow } from "./watch-model";
import { WatchScreen } from "./watch-screen";

// What can go wrong (#1255): a crisis row that leads anywhere but the kit, or
// gives an exact time; an empty list that reads as if nothing was checked; rows
// past the first page nobody can reach.

const server = vi.hoisted(() => ({
	asked: [] as number[],
	loadMore: vi.fn(),
	rows: {} as Record<string, unknown[]>,
	status: "Exhausted",
}));
vi.mock("convex/react", () => ({
	useConvexAuth: () => ({ isAuthenticated: true }),
	usePaginatedQuery: (
		_: unknown,
		{ kind, now }: { kind: WatchKind; now: number }
	) => {
		if (kind === "crisis") {
			server.asked.push(now);
		}
		return {
			loadMore: server.loadMore,
			results: server.rows[kind] ?? [],
			status: server.status,
		};
	},
}));

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	server.asked = [];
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
});
