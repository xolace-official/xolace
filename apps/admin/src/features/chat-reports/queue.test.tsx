import {
	cleanup,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatReportsScreen } from "./chat-reports-screen";

// What can go wrong (#1316): something severe is lost among the rest or below an older page; one
// that is overdue looks like any other; a closed one can't be found again. And (#1317): someone stopped can't be found, or can't be let go.

const NOW = Date.UTC(2026, 11, 20, 15);
const HOUR = 3_600_000;

const server = vi.hoisted(() => ({
	lift: vi.fn(),
	loadMore: vi.fn(),
	queues: {} as Record<string, { results: unknown[]; status: string }>,
	restrictions: { results: [] as unknown[], status: "Exhausted" },
}));
const toast = vi.hoisted(() => ({ info: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("convex/react", () => ({
	useConvex: () => ({
		connectionState: () => ({ isWebSocketConnected: true }),
	}),
	useConvexAuth: () => ({ isAuthenticated: true }),
	useMutation: () => server.lift,
	usePaginatedQuery: (_: never, args: { now?: number; show?: string }) => ({
		loadMore: (count: number) => server.loadMore(args.show ?? args.now, count),
		...(args.show ? server.queues[args.show] : server.restrictions),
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
	vi.clearAllMocks();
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

describe("the restrictions", () => {
	const DAY = 24 * HOUR;
	const BAN = {
		_id: "s1",
		about: { isDeleted: false, name: "River", role: "xolacer" },
		by: "staff",
		byClerkUserId: "user_ash",
		createdAt: NOW - HOUR,
		kind: "ban",
		reportId: "r1",
	};
	const AUTO = {
		_id: "s2",
		about: { isDeleted: false, name: "Camper AB12", role: "seeker" },
		by: "auto",
		createdAt: NOW - HOUR,
		isBannedToo: false,
		kind: "restrict",
		reportId: "r2",
		until: NOW + DAY,
	};
	const show = (results: unknown[], status = "Exhausted") => {
		server.restrictions = { results, status };
		return open("?show=restrictions");
	};
	const lift = async (whose: string, act: string) => {
		await userEvent.click(
			screen.getByRole("button", { name: `Lift for ${whose}` })
		);
		const dialog = await screen.findByRole("alertdialog");
		expect(server.lift).not.toHaveBeenCalled();
		await userEvent.click(within(dialog).getByRole("button", { name: act }));
	};

	it("say who, until when, by whom, and from which report", () => {
		show([BAN, AUTO, { ...AUTO, _id: "s3", until: NOW }]);
		const rows = screen.getAllByRole("row").slice(1);
		expect(rows.map((one) => one.textContent)).toEqual([
			"River · XolacerBannedFor gooduser_ashOpen the reportLift",
			"Camper AB12 · SeekerRestricted21 Dec 2026, 15:00 UTCAutomaticOpen the reportLift",
		]);
		expect(
			screen
				.getAllByRole("link", { name: "Open the report" })
				.map((link) => link.getAttribute("href"))
		).toEqual(["/chat-reports/r1", "/chat-reports/r2"]);
	});

	it("say of someone banned who came back that they did, and until when", () => {
		const until = NOW + 30 * DAY;
		const OLD = { ...BAN, about: { isDeleted: true }, isReturn: false, until };
		const NEW = {
			...BAN,
			_id: "s4",
			about: { isDeleted: false },
			isReturn: true,
			until,
		};
		show([OLD, NEW]);
		const rows = screen.getAllByRole("row").slice(1);
		expect(rows.map((one) => one.textContent)).toEqual([
			"Deleted accountBanned19 Jan 2027, 15:00 UTCuser_ashOpen the reportLift",
			"Came back on a new accountBanned19 Jan 2027, 15:00 UTCuser_ashOpen the reportLift",
		]);
	});

	it.each([
		["the old account", { isDeleted: true }, false],
		["the new one", { isDeleted: false }, true],
	])(
		"say that lifting it for %s lifts it for both, and what goes with it",
		async (_, about, isReturn) => {
			show([{ ...BAN, about, isReturn, until: NOW + DAY }]);
			await userEvent.click(
				screen.getByRole("button", { name: "Lift for this person" })
			);
			expect((await screen.findByRole("alertdialog")).textContent).toContain(
				"They can use chat again, on any account they have or make. Their old chats stay ended. The record of their sign-in is deleted. This is logged with your name."
			);
		}
	);

	it("load more as of when they were opened", async () => {
		show([BAN], "CanLoadMore");
		vi.setSystemTime(NOW + 5 * 60_000);
		window.dispatchEvent(new Event("focus"));
		await userEvent.click(screen.getByRole("button", { name: "Load more" }));
		expect(server.loadMore.mock.calls).toEqual([[NOW, 25]]);
	});

	it("say that there are none", () => {
		show([]);
		expect(screen.getByText("Nobody is restricted")).toBeTruthy();
	});

	it("promise nobody who is banned too that they can send again", async () => {
		const asks = async (restriction: unknown) => {
			show([restriction]);
			await userEvent.click(
				screen.getByRole("button", { name: "Lift for Camper AB12" })
			);
			const { textContent } = await screen.findByRole("alertdialog");
			cleanup();
			return textContent;
		};
		const canSend = "They can send messages again right away";
		const cannot =
			"They're also banned from chat, so they still can't send messages.";
		const alone = await asks(AUTO);
		expect(alone).toContain(canSend);
		expect(alone).not.toContain(cannot);
		const both = await asks({ ...AUTO, isBannedToo: true });
		expect(both).toContain(cannot);
		expect(both).not.toContain(canSend);
		expect(both).toContain("no longer counts as a strike");
	});

	it("are lifted once it is confirmed, in words for each", async () => {
		const { rerender } = show([BAN, AUTO]);
		// The row goes at once, with its question still closing.
		server.lift.mockImplementation(() => {
			server.restrictions = { results: [AUTO], status: "Exhausted" };
			return Promise.resolve({ changed: true });
		});
		await lift("River", "Lift the ban");
		expect(server.lift.mock.calls).toEqual([[{ restrictionId: "s1" }]]);
		await waitFor(() =>
			expect(toast.success.mock.calls).toEqual([["Ban lifted"]])
		);
		rerender(
			<NuqsTestingAdapter hasMemory searchParams="?show=restrictions">
				<ChatReportsScreen />
			</NuqsTestingAdapter>
		);
		await waitFor(() =>
			expect(document.activeElement).toBe(
				screen.getByText("Everyone who can't send messages", { exact: false })
			)
		);
		server.lift.mockClear();
		server.lift.mockResolvedValue({ changed: false });
		await lift("Camper AB12", "Lift");
		await waitFor(() =>
			expect(toast.info.mock.calls).toEqual([["This was lifted already"]])
		);
	});
});
