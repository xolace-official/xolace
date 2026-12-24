import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PlanForm } from "./plan-form";

const plan = vi.hoisted(() =>
	vi.fn(async (_: unknown) => ({
		backfillId: "backfill_9",
		unknown: [] as string[],
	}))
);
vi.mock("convex/react", () => ({ useMutation: () => plan }));

afterEach(() => {
	cleanup();
	plan.mockClear();
});

const PLAN = /^Plan run/;
const IDS = "Clerk user ids";
const NAMED = /Named users/;
const FULL_HISTORY = /Full history/;

function setup() {
	const onPlanned = vi.fn();
	render(<PlanForm onPlanned={onPlanned} />);
	return { onPlanned, user: userEvent.setup() };
}

const submit = () => screen.getByRole("button", { name: PLAN });
const paste = (text: string) =>
	fireEvent.change(screen.getByLabelText(IDS), { target: { value: text } });

describe("PlanForm", () => {
	it("plans named users, once each, over their full history if ticked", async () => {
		const { onPlanned, user } = setup();
		await user.click(screen.getByRole("radio", { name: NAMED }));
		expect(submit()).toHaveProperty("disabled", true);

		paste("user_a, user_b\nuser_a  user_c\n");
		expect(screen.getByText("3 ids")).toBeTruthy();
		await user.click(screen.getByRole("checkbox", { name: FULL_HISTORY }));
		await user.click(submit());

		expect(plan).toHaveBeenCalledExactlyOnceWith({
			clerkUserIds: ["user_a", "user_b", "user_c"],
			fullHistory: true,
		});
		expect(onPlanned).toHaveBeenCalledWith("backfill_9");
	});
});
