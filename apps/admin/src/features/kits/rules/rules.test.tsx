import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import rules from "../../../../../../docs/support-kits/review-rules.md?raw";
import { RulesScreen } from "./rules-screen";

// What can go wrong: a reviewer without the repo reading nothing, or reading
// today's rules as the ones an older decision was made on.

afterEach(cleanup);

describe("RulesScreen", () => {
	it("shows the rules a decision names, the wording table too", () => {
		render(<RulesScreen asked="1" markdown={rules} />);

		expect(
			screen.getByRole("heading", { name: "Review rules, version 1" })
		).toBeTruthy();
		expect(
			screen.getByRole("heading", { name: "2. Not on the shelf" })
		).toBeTruthy();
		expect(screen.getByRole("columnheader", { name: "Out" })).toBeTruthy();
		expect(screen.queryByRole("status")).toBeNull();
	});

	it("says so when the decision was made on other rules", () => {
		render(<RulesScreen asked="0" markdown={rules} />);

		expect(screen.getByRole("status").textContent).toContain("used version 0");
	});
});
