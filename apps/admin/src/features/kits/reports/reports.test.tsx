import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Id } from "@xolace/backend/dataModel";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenCase } from "./report-model";
import { ReportScreen } from "./report-screen";

// What can go wrong (#1247): a kit upheld against with nothing for its maker to
// go by; an admin deciding on their own kit; an email kept in sight for anything
// but a reply; a decided report that can be decided again.

const server = vi.hoisted(() => ({
	answer: null as unknown,
	open: null as unknown,
	sent: [] as unknown[],
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("convex/react", () => ({
	useConvexAuth: () => ({ isAuthenticated: true }),
	useMutation:
		(fn: Parameters<typeof getFunctionName>[0]) => (args: unknown) => {
			server.sent.push([getFunctionName(fn), args]);
			return Promise.resolve(server.answer);
		},
	useQuery: () => server.open,
}));

const NAME_FIELD = /Type the kit's name/;
const NOW = Date.UTC(2026, 11, 20, 15);
const DAY = 86_400_000;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
	cleanup();
	server.sent.length = 0;
});

function renderCase(more: Partial<OpenCase> = {}) {
	server.open = {
		credit: { firstName: "Efua", kind: "person" },
		decidedAt: undefined,
		decidedBy: undefined,
		dueAt: NOW + DAY,
		id: "c1" as Id<"kit_report_cases">,
		kitId: "k1" as Id<"kits">,
		list: [
			{
				createdAt: 1,
				email: "ama@example.com",
				id: "p1" as Id<"kit_reports">,
				note: "It says skip meals",
				reason: "eating_disorders",
				surface: "web",
				version: 2,
			},
			{
				createdAt: 1,
				id: "p2" as Id<"kit_reports">,
				reason: "something_else",
				spam: true,
				surface: "shelf",
				version: 2,
			},
		],
		maker: {
			delistedAt: [NOW - DAY, NOW - 91 * DAY],
			past: { approved: 1, changesAsked: 0, rejected: 0 },
			paused: false,
			profileId: "p" as Id<"emotional_profiles">,
			takenDown: 0,
			type: "user",
		},
		openedAt: 1,
		own: false,
		reports: 2,
		serious: true,
		shelf: "delisted",
		state: "open",
		version: {
			coverKey: "ember",
			forWhen: "The night before an exam",
			id: "v1" as Id<"kit_versions">,
			items: [],
			name: "Exam night",
			needs: [],
			number: 2,
		},
		...more,
	} satisfies OpenCase;
	render(<ReportScreen id="c1" />);
}

const button = (name: string) => screen.getByRole("button", { name });

describe("a reported kit", () => {
	it("shows what each report says, how many, and the delistings that count", () => {
		renderCase();
		expect(screen.getByText("Reported 2 times")).toBeTruthy();
		expect(screen.getByText("Eating disorders")).toBeTruthy();
		expect(screen.getByText("Selling something or spam")).toBeTruthy();
		expect(screen.getByRole("link", { name: "ama@example.com" })).toBeTruthy();
		expect(
			screen.getByText("1 delisting in 90 days", { exact: false })
		).toBeTruthy();
	});

	it("stops counting the delistings from before a pause was lifted", () => {
		renderCase({
			maker: {
				delistedAt: [NOW - DAY],
				liftedAt: NOW - 1,
				past: { approved: 1, changesAsked: 0, rejected: 0 },
				paused: false,
				takenDown: 0,
				type: "user",
			},
		});
		expect(screen.queryByText("delisting", { exact: false })).toBeNull();
	});

	it("can be answered by taking the kit down, and says when that leaves the report open", async () => {
		server.answer = { reportOpen: true };
		renderCase();
		await userEvent.click(button("Take down"));
		await userEvent.click(screen.getByRole("combobox", { name: "Reason" }));
		await userEvent.click(
			await screen.findByRole("option", {
				name: "It puts children or teens at risk",
			})
		);
		await userEvent.type(
			screen.getByRole("textbox", { name: NAME_FIELD }),
			"Exam night"
		);
		await userEvent.click(button("Take the kit down"));
		expect(server.sent).toMatchObject([
			[
				"admin/kitTakedowns:takeDown",
				{ caseId: "c1", kitId: "k1", reason: "child_safety" },
			],
		]);
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith(
				expect.stringContaining("The report is still open")
			)
		);
	});

	it("is dismissed as it is, or upheld only with a reason for its maker", async () => {
		renderCase();
		expect(button("Uphold and delist").hasAttribute("disabled")).toBe(true);
		await userEvent.click(
			screen.getByRole("combobox", { name: "Reason, if you uphold it" })
		);
		await userEvent.click(
			await screen.findByRole("option", {
				name: "It's about fasting or eating less",
			})
		);
		await userEvent.click(button("Uphold and delist"));
		await userEvent.click(button("Dismiss"));
		expect(server.sent).toEqual([
			[
				"admin/kitReports:uphold",
				{ caseId: "c1", note: undefined, reason: "fasting" },
			],
			["admin/kitReports:dismiss", { caseId: "c1" }],
		]);
	});

	it.each([
		["whoever made or entered it", { own: true }],
		[
			"anyone, once it's decided",
			{ decidedBy: "user_1", state: "upheld" as const },
		],
	])("leaves %s nothing to decide", (_, more) => {
		renderCase(more);
		expect(screen.queryByRole("button")).toBeNull();
	});
});
