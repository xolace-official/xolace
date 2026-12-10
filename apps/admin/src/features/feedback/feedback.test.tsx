import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Id } from "@xolace/backend/dataModel";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FeedbackDetail } from "./feedback-detail";
import { FeedbackTable } from "./feedback-table";
import type { AdminFeedback, FeedbackKind, FeedbackRow } from "./labels";

// What can go wrong: a stored kind shows as its code ("bug", "general")
// instead of the label staff know; the email shows, or reads as known, for
// someone who said no; resolve / reopen calls the wrong status.

afterEach(cleanup);

const DEC_10 = Date.UTC(2026, 11, 10, 12);
const ADDRESS = "maker@example.com";
const MARK_RESOLVED = /mark resolved/i;
const REOPEN = /reopen/i;
const NO_CONSENT = /didn't agree/;
const FLAGGED = /flagged chat message/;
const NO_WORDS = /No words were kept/;

const row = (kind: FeedbackKind, n: number): FeedbackRow => ({
	_id: `feedback_${n}` as Id<"product_feedback">,
	appVersion: "1.18.0",
	createdAt: DEC_10,
	firstLine: kind === "flag" ? "" : `${kind} text`,
	kind,
	platform: "ios",
	route: "/pieces/new",
	status: "new",
});

const item = (over: Partial<AdminFeedback> = {}): AdminFeedback => ({
	_id: "feedback_1" as Id<"product_feedback">,
	context: {
		appVersion: "1.18.0",
		platform: "ios",
		route: "/pieces/new",
		themeName: "quiet",
	},
	createdAt: DEC_10,
	kind: "bug",
	mayContact: false,
	profileId: "profile_1" as Id<"emotional_profiles">,
	status: "new",
	text: "the piece never finished",
	...over,
});

/** The definition beside the term `label`. */
const fact = (label: string) => {
	const term = screen.getByText(label, { selector: "dt" });
	const definition = term.nextElementSibling;
	if (!definition) {
		throw new Error(`no definition for ${label}`);
	}
	return definition as HTMLElement;
};

describe("FeedbackTable", () => {
	it("labels each kind as staff know it", () => {
		const kinds: FeedbackKind[] = ["bug", "idea", "concern", "flag", "general"];
		render(
			<FeedbackTable empty="Nothing yet." now={DEC_10} rows={kinds.map(row)} />
		);
		const labels = screen
			.getAllByRole("row")
			.slice(1)
			.map((tableRow) => within(tableRow).getAllByRole("cell")[0]?.textContent);
		expect(labels).toEqual(["Problem", "Idea", "Concern", "Flag", "Other"]);
	});
});

describe("FeedbackDetail", () => {
	it("leaves the email empty when the sender didn't agree to be contacted", () => {
		render(
			<FeedbackDetail
				email={undefined}
				item={item({ mayContact: false })}
				onSetStatus={vi.fn()}
			/>
		);
		const email = fact("Email");
		expect(email.textContent).toMatch(NO_CONSENT);
		expect(email.textContent).not.toContain("@");
		expect(within(email).queryByRole("link")).toBeNull();
	});

	it("shows the address when they said yes", () => {
		render(
			<FeedbackDetail
				email={{ address: ADDRESS, status: "found" }}
				item={item({ mayContact: true })}
				onSetStatus={vi.fn()}
			/>
		);
		expect(within(fact("Email")).getByRole("link").textContent).toBe(ADDRESS);
	});

	it("calls an item with no words a flag only when it is one", () => {
		render(
			<FeedbackDetail
				email={undefined}
				item={item({ kind: "general", text: "" })}
				onSetStatus={vi.fn()}
			/>
		);
		expect(screen.queryByText(FLAGGED)).toBeNull();
		expect(screen.getByText(NO_WORDS)).toBeTruthy();
		cleanup();
		render(
			<FeedbackDetail
				email={undefined}
				item={item({ kind: "flag", text: "" })}
				onSetStatus={vi.fn()}
			/>
		);
		expect(screen.getByText(FLAGGED)).toBeTruthy();
	});

	it("resolves a new item", async () => {
		const onSetStatus = vi.fn(async () => true);
		render(
			<FeedbackDetail
				email={undefined}
				item={item()}
				onSetStatus={onSetStatus}
			/>
		);
		await userEvent
			.setup()
			.click(screen.getByRole("button", { name: MARK_RESOLVED }));
		expect(onSetStatus).toHaveBeenCalledWith("resolved");
	});

	it("reopens a resolved item", async () => {
		const onSetStatus = vi.fn(async () => true);
		render(
			<FeedbackDetail
				email={undefined}
				item={item({
					resolvedAt: DEC_10,
					resolvedBy: "user_staff",
					status: "resolved",
				})}
				onSetStatus={onSetStatus}
			/>
		);
		expect(screen.queryByRole("button", { name: MARK_RESOLVED })).toBeNull();
		await userEvent.setup().click(screen.getByRole("button", { name: REOPEN }));
		expect(onSetStatus).toHaveBeenCalledWith("new");
	});
});
