import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Decision } from "./decision";

// What can go wrong (#1244): a kit approved before every step is checked, or
// by whoever made it; a kit sent back with nothing to tell its maker; words
// Xolace flagged read past; a submission that's late not standing out. And
// (#1245) an appeal decided by who rejected it, or read without what it's
// about; a new version whose change is missed among what was approved before.

afterEach(cleanup);

const STEPS = [
	"Banned for everyone",
	"Not on the shelf",
	"Health claims",
	"Names a person",
];

const button = (name: string) => screen.getByRole("button", { name });
const tick = (name: string) =>
	userEvent.click(screen.getByRole("checkbox", { name }));
const isOff = (name: string) => button(name).hasAttribute("disabled");

function renderDecision(props: Partial<ComponentProps<typeof Decision>> = {}) {
	const onDecide = vi.fn(async () => true);
	render(
		<Decision
			kind={undefined}
			onDecide={onDecide}
			own={false}
			rejectedIt={false}
			{...props}
		/>
	);
	return onDecide;
}

describe("Decision", () => {
	it("keeps Approve disabled until all four steps are ticked, and again if one is unticked", async () => {
		const onDecide = renderDecision();
		expect(isOff("Approve")).toBe(true);
		for (const step of STEPS) {
			expect(isOff("Approve")).toBe(true);
			// biome-ignore lint/performance/noAwaitInLoops: one tick at a time is what's tested
			await tick(step);
		}
		expect(isOff("Approve")).toBe(false);

		await tick("Health claims");
		expect(isOff("Approve")).toBe(true);
		await tick("Health claims");
		await userEvent.click(button("Approve"));
		expect(onDecide).toHaveBeenCalledWith({
			note: undefined,
			outcome: "approved",
			reason: undefined,
		});
	});

	it.each([
		["made or entered the kit", { own: true }],
		["rejected it and it's appealed", { rejectedIt: true }],
	])("gives an admin who %s nothing to decide with", (_, who) => {
		renderDecision(who);
		expect(screen.queryByRole("button")).toBeNull();
		expect(
			screen.getByText("another admin decides", { exact: false })
		).toBeTruthy();
	});

	it("keeps a kit whose content is gone, asks its maker, or delists it", async () => {
		const onDecide = renderDecision({ kind: "content_gone" });
		expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
		expect(screen.queryByRole("checkbox")).toBeNull();
		await userEvent.click(button("Keep it as it is"));
		await userEvent.type(
			screen.getByRole("textbox", { name: "Note to the maker" }),
			"Try the slow one"
		);
		await userEvent.click(button("Ask for changes"));
		await userEvent.click(button("Delist until it's fixed"));
		expect(onDecide.mock.calls).toEqual([
			[{ note: undefined, outcome: "approved" }],
			[{ note: "Try the slow one", outcome: "changes_asked" }],
			[{ note: "Try the slow one", outcome: "rejected" }],
		]);
	});
});
