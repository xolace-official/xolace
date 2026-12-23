import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Id } from "@xolace/backend/dataModel";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppealCard } from "./appeal-card";
import { Decided } from "./decided";
import { Decision } from "./decision";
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
// Xolace flagged read past; a submission that's late not standing out. And
// (#1245) an appeal decided by who rejected it, or read without what it's
// about; a new version whose change is missed among what was approved before.

afterEach(cleanup);

const HOUR = 3_600_000;
const CHANGE_TAGS = /New|Reworded|What it does changed/;
const OPENS_LINK = /opens its link again and nothing more/;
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

const version = (items: StaffVersion["items"]): StaffVersion => ({
	coverKey: "ember",
	forWhen: "The night before an exam",
	id: "v1" as Id<"kit_versions">,
	items,
	name: "Exam night",
	needs: [{ label: "Exams", slug: "exams" }],
	number: 1,
});

async function pickReason(name: string) {
	await userEvent.click(
		screen.getByRole("combobox", { name: "Reason, unless you approve" })
	);
	await userEvent.click(await screen.findByRole("option", { name }));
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

describe("KitVersion", () => {
	it("marks what Xolace drafted and the flags the maker kept, on the items they're on", () => {
		render(
			<KitVersion
				version={version([
					item("Walk"),
					item("Breathe", { draftedBy: "xolace" }),
					item("Call Kofi", { keptFlags: ["names_person"] }),
				])}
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

	it("says what a new version changes, on the item it's about and as it was", () => {
		const timer = (minutes: number) => ({ kind: "timer" as const, minutes });
		render(
			<KitVersion
				diff={{
					items: [
						{
							actionChanged: true,
							change: "changed",
							itemKey: "breathe",
							reworded: true,
							was: item("Breathe", { action: timer(5), itemKey: "breathe" }),
						},
						{ change: "added", itemKey: "nap" },
						{ change: "removed", itemKey: "tea", was: item("Make tea") },
					],
					name: "Exams",
					needs: [
						{ label: "Sleep", slug: "sleep" },
						{ label: "Money", slug: "money" },
					],
					since: 3,
				}}
				version={version([
					item("Walk"),
					item("Breathe out", { action: timer(10), itemKey: "breathe" }),
					item("Nap", { itemKey: "nap" }),
				])}
			/>
		);
		const text = (name: string) =>
			screen.getByRole("heading", { name }).closest("li")?.textContent ?? "";
		expect(text("Walk")).not.toMatch(CHANGE_TAGS);
		expect(text("Breathe out")).toMatch(CHANGE_TAGS);
		expect(text("Breathe out")).toContain("Does was: 5-minute timer");
		expect(text("Breathe out")).toContain("Name was: Breathe");
		expect(text("Nap")).toContain("New");
		const taken = screen.getByRole("region", { name: "Taken out" });
		expect(taken.textContent).toContain("Make tea");
		const kit = screen.getByRole("region", { name: "What changes" });
		expect(kit.textContent).toContain("Against version 3");
		expect(kit.textContent).toContain("Name was: Exams");
		expect(kit.textContent).toContain("Needs were: Sleep · Money");
	});
});

describe("a delisted kit's fix", () => {
	it("says that approving one for its link doesn't put it on the shelf", () => {
		renderDecision({ kind: "link_fix" });
		expect(screen.getByText(OPENS_LINK)).toBeTruthy();
		cleanup();
		renderDecision({ kind: "fix" });
		expect(screen.queryByText(OPENS_LINK)).toBeNull();
	});

	it("doesn't call the version before one that's on the shelf", () => {
		const diff = { items: [], since: 3 };
		const changes = () =>
			screen.getByRole("region", { name: "What changes" }).textContent;
		render(<KitVersion diff={diff} kind="link_fix" version={version([])} />);
		expect(changes()).toBe("The same as version 3, which was delisted.");
		cleanup();
		render(<KitVersion diff={diff} kind="update" version={version([])} />);
		expect(changes()).toBe("The same as version 3, which is on the shelf.");
	});
});

describe("QueueTable", () => {
	const row = (
		name: string,
		dueAt: number,
		more: Partial<QueueRow> = {}
	): QueueRow => ({
		appeal: false,
		dueAt,
		id: name as Id<"kit_reviews">,
		makerType: "user",
		name,
		own: false,
		rejectedIt: false,
		submittedAt: 0,
		...more,
	});

	it("tags what isn't a kit's first review", () => {
		render(
			<QueueTable
				now={0}
				rows={[
					row("First", 1),
					row("Update", 1, { kind: "update" }),
					row("Asked again", 1, { appeal: true, rejectedIt: true }),
					row("Gone", 1, { kind: "content_gone" }),
					row("Fixed", 1, { kind: "fix" }),
					row("Teen's", 1, { kind: "link_fix" }),
				]}
			/>
		);
		const tags = (name: string) =>
			screen.getByRole("link", { name }).parentElement?.textContent;
		expect(tags("First")).toBe("First");
		expect(tags("Update")).toBe("UpdateNew version");
		expect(tags("Asked again")).toBe("Asked againAppealYou rejected it");
		expect(tags("Gone")).toBe("GoneContent gone");
		expect(tags("Fixed")).toBe("FixedFix");
		expect(tags("Teen's")).toBe("Teen'sFix, link only");
	});

	it("shows a late kit in red, with how late", () => {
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

	it("stands beside the maker's note on an appeal", () => {
		render(
			<AppealCard
				first={{
					...review,
					note: "The title promises too much",
					reason: "health_claim",
					state: "rejected",
				}}
				note="It's about resting"
			/>
		);
		expect(screen.getByText("“It's about resting”")).toBeTruthy();
		expect(screen.getByText("Rejected")).toBeTruthy();
		expect(screen.getByText("“The title promises too much”")).toBeTruthy();
	});
});
