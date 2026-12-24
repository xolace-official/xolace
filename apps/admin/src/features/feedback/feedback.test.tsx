import { cleanup, render, screen, within } from "@testing-library/react";
import type { Id } from "@xolace/backend/dataModel";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FeedbackDetail } from "./feedback-detail";
import type { AdminFeedback } from "./labels";

// What can go wrong: a stored kind shows as its code ("bug", "general")
// instead of the label staff know; the email shows, or reads as known, for
// someone who said no; resolve / reopen calls the wrong status.

afterEach(cleanup);

const DEC_10 = Date.UTC(2026, 11, 10, 12);
const NO_CONSENT = /didn't agree/;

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
});
