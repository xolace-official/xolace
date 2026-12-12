import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MEMORY_BACKFILL_MAX_NAMED_USERS } from "@xolace/backend/shared";
import { ConvexError } from "convex/values";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PlanForm } from "./plan-form";

const PLANNED = { backfillId: "backfill_9", unknown: [] as string[] };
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
const AT_MOST = /at most 500/;
const IDS = "Clerk user ids";
const FREE = /Planning is free/;
const SPENDS = /Starting it spends money/;
const NAMED = /Named users/;
const FULL_HISTORY = /Full history/;
const NO_USER = /No user found for 1 id/;

function setup() {
	const onPlanned = vi.fn();
	render(<PlanForm onPlanned={onPlanned} />);
	return { onPlanned, user: userEvent.setup() };
}

const submit = () => screen.getByRole("button", { name: PLAN });
const paste = (text: string) =>
	fireEvent.change(screen.getByLabelText(IDS), { target: { value: text } });

describe("PlanForm", () => {
	it("says planning is free and starting spends money", () => {
		setup();
		expect(screen.getByText(FREE)).toBeTruthy();
		expect(screen.getByText(SPENDS)).toBeTruthy();
	});

	it("plans everyone active in the last 90 days, with no ids", async () => {
		const { onPlanned, user } = setup();
		expect(screen.queryByLabelText(IDS)).toBeNull();
		expect(screen.queryByRole("checkbox")).toBeNull();

		await user.click(submit());

		expect(plan).toHaveBeenCalledExactlyOnceWith({});
		expect(onPlanned).toHaveBeenCalledWith("backfill_9");
	});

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

	it("won't plan more named users than the backend takes", async () => {
		const { user } = setup();
		await user.click(screen.getByRole("radio", { name: NAMED }));
		const ids = Array.from(
			{ length: MEMORY_BACKFILL_MAX_NAMED_USERS + 1 },
			(_, i) => `user_${i}`
		);
		paste(ids.join("\n"));

		expect(screen.getByText(AT_MOST)).toBeTruthy();
		expect(submit()).toHaveProperty("disabled", true);

		paste(ids.slice(1).join("\n"));
		expect(screen.queryByText(AT_MOST)).toBeNull();
		expect(submit()).toHaveProperty("disabled", false);
	});

	it("lists the ids that found no one", async () => {
		plan.mockResolvedValueOnce({ ...PLANNED, unknown: ["user_gone"] });
		const { onPlanned, user } = setup();
		await user.click(screen.getByRole("radio", { name: NAMED }));
		paste("user_a user_gone");
		await user.click(submit());

		expect(await screen.findByText("user_gone")).toBeTruthy();
		expect(screen.getByText(NO_USER)).toBeTruthy();
		expect(onPlanned).toHaveBeenCalledWith("backfill_9");

		// Editing the form, full history included, clears what the last plan said.
		await user.click(screen.getByRole("checkbox", { name: FULL_HISTORY }));
		expect(screen.queryByText("user_gone")).toBeNull();
	});

	it("shows a refusal in plain words when no id found anyone", async () => {
		plan.mockRejectedValueOnce(
			new ConvexError({
				code: "user_not_found",
				message: "None of the users named was found.",
			})
		);
		const { onPlanned, user } = setup();
		await user.click(screen.getByRole("radio", { name: NAMED }));
		paste("user_x");
		await user.click(submit());

		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toContain("None of the ids matched a user");
		expect(alert.textContent).toContain("user_not_found");
		expect(onPlanned).not.toHaveBeenCalled();
	});
});
