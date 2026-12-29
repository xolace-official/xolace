import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Id } from "@xolace/backend/dataModel";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EscalationDetail } from "./escalation-detail";
import type { AdminEscalation, EscalationRow } from "./labels";

// What can go wrong (#992): a stored code shows instead of the label staff
// know ("explicit_crisis_language", "telegram"); the person can't be found
// from the event; a reviewed event still offers the review form, or a
// review sends other notes than typed.

afterEach(cleanup);

const DEC_10 = Date.UTC(2026, 11, 10, 12);
const MARK_REVIEWED = /mark reviewed/i;

const row: EscalationRow = {
	_id: "event_1" as Id<"escalation_events">,
	actionTaken: "crisis_line_presented",
	createdAt: DEC_10,
	review: "unreviewed",
	source: "telegram",
	triggerConfidence: 0.912,
	triggerType: "explicit_crisis_language",
};

const event = (over: Partial<AdminEscalation> = {}): AdminEscalation => ({
	...row,
	clerkUserId: "user_2abc",
	profileId: "profile_1" as Id<"emotional_profiles">,
	resourcesPresented: ["Ghana Mental Health Authority"],
	triggerEvidence: "Moderation: self-harm/intent (0.91).",
	...over,
});

describe("EscalationDetail", () => {
	it("says who it was, linked to their admin pages", () => {
		render(<EscalationDetail event={event()} onMarkReviewed={vi.fn()} />);
		const link = screen.getByRole("link", { name: "profile_1" });
		expect(link.getAttribute("href")).toBe("/credits?user=profile_1");
		expect(screen.getByText("user_2abc")).toBeTruthy();
	});

	it("links the chat report it came from, when it came from one", () => {
		const { rerender } = render(
			<EscalationDetail
				event={event({ reportId: "r1" as Id<"moderation_reports"> })}
				onMarkReviewed={vi.fn()}
			/>
		);
		expect(
			screen
				.getByRole("link", { name: "Open the chat report" })
				.getAttribute("href")
		).toBe("/chat-reports/r1");
		rerender(<EscalationDetail event={event()} onMarkReviewed={vi.fn()} />);
		expect(
			screen.queryByRole("link", { name: "Open the chat report" })
		).toBeNull();
	});

	it("sends the notes typed when marked reviewed", async () => {
		const onMarkReviewed = vi.fn(async () => true);
		render(
			<EscalationDetail event={event()} onMarkReviewed={onMarkReviewed} />
		);
		expect(screen.getByText("Ghana Mental Health Authority")).toBeTruthy();

		await userEvent.type(
			screen.getByLabelText("Review notes (optional)"),
			"Right line for GH"
		);
		await userEvent.click(screen.getByRole("button", { name: MARK_REVIEWED }));
		expect(onMarkReviewed).toHaveBeenCalledWith("Right line for GH");
	});
});
