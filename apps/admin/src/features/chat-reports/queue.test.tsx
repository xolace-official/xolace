import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatReportsScreen } from "./chat-reports-screen";

// What can go wrong (#1316): something severe is lost among the rest or below an older page; one
// that is overdue looks like any other; a closed one can't be found again.

const NOW = Date.UTC(2026, 11, 20, 15);
const HOUR = 3_600_000;

const server = vi.hoisted(() => ({
	loadMore: vi.fn(),
	queues: {} as Record<string, { results: unknown[]; status: string }>,
}));
vi.mock("convex/react", () => ({
	useConvexAuth: () => ({ isAuthenticated: true }),
	usePaginatedQuery: (_: never, { show }: { show: string }) => ({
		loadMore: (count: number) => server.loadMore(show, count),
		...server.queues[show],
	}),
}));

const NONE = { results: [], status: "Exhausted" };
const row = (over: object = {}) => ({
	_id: "r1",
	about: { isDeleted: false, name: "River", role: "xolacer" },
	createdAt: NOW - HOUR,
	dueAt: NOW + 5 * HOUR,
	reason: "money",
	source: "member",
	status: "open",
	...over,
});

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
	server.loadMore.mockClear();
	server.queues = { closed: NONE, normal: NONE, severe: NONE, xolacer: NONE };
});
afterEach(() => {
	vi.useRealTimers();
	cleanup();
});

const open = (searchParams = "") =>
	render(
		<NuqsTestingAdapter hasMemory searchParams={searchParams}>
			<ChatReportsScreen />
		</NuqsTestingAdapter>
	);
const list = (name: string) => within(screen.getByRole("region", { name }));

describe("the queue", () => {
	it("has the severe first, then those of a Xolacer, then the rest, each paged by itself", async () => {
		server.queues.severe = { results: [row()], status: "CanLoadMore" };
		server.queues.normal = { results: [row()], status: "Exhausted" };
		open();
		expect(
			screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)
		).toEqual(["Severe", "About a Xolacer", "Everything else"]);
		expect(list("Severe").getByText("Look within 24 hours.")).toBeTruthy();
		expect(list("About a Xolacer").getByText("None")).toBeTruthy();
		expect(
			list("Everything else").getByText("Look within 72 hours.")
		).toBeTruthy();

		await userEvent.click(screen.getByRole("button", { name: "Load more" }));
		expect(server.loadMore.mock.calls).toEqual([["severe", 25]]);
	});

	it("says why, of whom, by whom and how long is left, and opens the report", () => {
		server.queues.severe = {
			results: [
				row({ reason: "minors", source: "classifier" }),
				row({ _id: "r2", about: { isDeleted: true }, dueAt: NOW - 3 * HOUR }),
			],
			status: "Exhausted",
		};
		open();
		const [first, second] = list("Severe").getAllByRole("row").slice(1);
		expect(first?.textContent).toBe(
			"Harm to someone under 18River · XolacerThe safety check20 Dec 2026, 14:00 UTC5 h left"
		);
		expect(second?.textContent).toBe(
			"Asked for money, or tried to sellDeleted accountSomeone in the chat20 Dec 2026, 14:00 UTC3 h overdue"
		);
		expect(
			screen
				.getByRole("link", { name: "Harm to someone under 18" })
				.getAttribute("href")
		).toBe("/chat-reports/r1");
	});

	it("waits for all three before it says that there is nothing", () => {
		server.queues.normal = { results: [], status: "LoadingFirstPage" };
		const { unmount } = open();
		expect(screen.getByText("Reading the chat reports…")).toBeTruthy();
		unmount();
		server.queues.normal = NONE;
		open();
		expect(screen.getByText("Nothing to look at")).toBeTruthy();
	});

	it("has the closed ones a tab away, with how each ended", async () => {
		server.queues.closed = {
			results: [
				row({ action: "hide", status: "actioned" }),
				row({ _id: "r2", action: "dismiss", status: "dismissed" }),
			],
			status: "Exhausted",
		};
		open();
		await userEvent.click(screen.getByRole("tab", { name: "Closed" }));
		expect(screen.getByRole("columnheader", { name: "Outcome" })).toBeTruthy();
		expect(screen.getByText("Upheld")).toBeTruthy();
		expect(screen.getByText("Dismissed")).toBeTruthy();
		expect(screen.queryByText("5 h left")).toBeNull();
	});

	it("opens on the closed ones by their address", () => {
		open("?show=closed");
		expect(screen.getByText("No closed reports yet")).toBeTruthy();
	});
});
