import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Id } from "@xolace/backend/dataModel";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Decided } from "./decided";
import { DecisionCard } from "./decision-card";
import { KitVersion } from "./kit-version";
import { QueueTable } from "./queue-table";
import {
	kitsAttention,
	type QueueRow,
	type StaffVersion,
	weekStart,
} from "./review-model";

// What can go wrong (#1244): a kit approved before every step is checked, or
// by whoever made it; a kit sent back with nothing to tell its maker; words
// Xolace flagged read past; a submission that's late not standing out.

afterEach(cleanup);

const HOUR = 3_600_000;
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

function renderDecision(own = false) {
	const onDecide = vi.fn(async () => true);
	render(<DecisionCard onDecide={onDecide} own={own} />);
	return onDecide;
}

async function pickReason(name: string) {
	await userEvent.click(
		screen.getByRole("combobox", { name: "Reason, unless you approve" })
	);
	await userEvent.click(await screen.findByRole("option", { name }));
}

describe("DecisionCard", () => {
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

	it("sends a kit back only with a reason the maker can act on", async () => {
		const onDecide = renderDecision();
		expect(isOff("Ask for changes")).toBe(true);
		expect(isOff("Reject")).toBe(true);

		await pickReason("Something else, in the note");
		expect(isOff("Reject")).toBe(true);
		await userEvent.type(
			screen.getByRole("textbox", { name: "Note to the maker" }),
			"Say what the timer is for"
		);
		await userEvent.click(button("Ask for changes"));

		expect(onDecide).toHaveBeenCalledWith({
			note: "Say what the timer is for",
			outcome: "changes_asked",
			reason: "something_else",
		});
	});

	it("gives an admin who made or entered the kit nothing to decide with", () => {
		renderDecision(true);
		expect(screen.queryByRole("button")).toBeNull();
		expect(
			screen.getByText("another admin decides", { exact: false })
		).toBeTruthy();
	});
});

describe("KitVersion", () => {
	it("marks what Xolace drafted and the flags the maker kept, on the items they're on", () => {
		const item = (
			name: string,
			more: Partial<StaffVersion["items"][number]> = {}
		): StaffVersion["items"][number] => ({
			draftedBy: "maker",
			howToTell: "",
			itemKey: name,
			keptFlags: [],
			kind: "plain",
			name,
			steps: [],
			whenToUse: "",
			...more,
		});
		render(
			<KitVersion
				version={{
					coverKey: "ember",
					forWhen: "The night before an exam",
					id: "v1" as Id<"kit_versions">,
					items: [
						item("Walk"),
						item("Breathe", { draftedBy: "xolace" }),
						item("Call Kofi", { keptFlags: ["names_person"] }),
					],
					name: "Exam night",
					needs: [{ label: "Exams", slug: "exams" }],
					number: 1,
				}}
			/>
		);
		const [walk, breathe, call] = screen.getAllByRole("listitem");
		const marks = (el?: HTMLElement) =>
			["Drafted by Xolace", "Names a person, kept"].filter(
				(text) => el && within(el).queryByText(text)
			);
		expect(marks(walk)).toEqual([]);
		expect(marks(breathe)).toEqual(["Drafted by Xolace"]);
		expect(marks(call)).toEqual(["Names a person, kept"]);
	});
});

describe("QueueTable", () => {
	it("shows a late kit in red, with how late", () => {
		const row = (name: string, dueAt: number): QueueRow => ({
			dueAt,
			id: name as Id<"kit_reviews">,
			makerType: "user",
			name,
			own: false,
			submittedAt: 0,
		});
		render(
			<QueueTable
				now={100 * HOUR}
				rows={[row("Late", 95 * HOUR), row("Fine", 131 * HOUR)]}
			/>
		);
		expect(screen.getByText("5 h overdue").className).toContain("text-coral");
		expect(screen.getByText("31 h left").className).not.toContain("text-coral");
	});
});

describe("Overview's count", () => {
	it("says how many wait and how many are late, and nothing when none do", () => {
		const load = (waiting: number, overdue: number) => ({
			decided: [],
			overdue,
			waiting,
		});
		expect(kitsAttention(load(0, 0))).toEqual([]);
		expect(kitsAttention(load(1, 0))[0]?.title).toBe(
			"1 kit is waiting for review"
		);
		expect(kitsAttention(load(3, 2))[0]).toMatchObject({
			reason: "2 overdue",
			title: "3 kits are waiting for review",
		});
	});

	it("counts the week from Monday", () => {
		const sunday = new Date(2026, 11, 20, 23).getTime();
		const monday = new Date(2026, 11, 21, 1).getTime();
		expect(weekStart(sunday)).toBe(new Date(2026, 11, 14).getTime());
		expect(weekStart(monday)).toBe(new Date(2026, 11, 21).getTime());
	});
});

describe("Decided", () => {
	const review = {
		decidedAt: 1,
		decidedBy: "user_1",
		dueAt: 2,
		id: "r1" as Id<"kit_reviews">,
		state: "approved" as const,
		submittedAt: 0,
		versionId: "v1" as Id<"kit_versions">,
	};
	const line = () => screen.getByText("user_1").parentElement?.textContent;

	it("names the rules it was decided on, and ends cleanly with none kept", () => {
		const { rerender } = render(
			<Decided review={{ ...review, rulesVersion: "1" }} />
		);
		expect(line()?.endsWith("by user_1, rules version 1")).toBe(true);

		rerender(<Decided review={review} />);
		expect(line()?.endsWith("by user_1")).toBe(true);
	});
});
