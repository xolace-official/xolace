import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Id } from "@xolace/backend/dataModel";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KitScreen } from "../all/kit-screen";
import type { StaffKit } from "../all/kits-model";
import { NewKitScreen } from "./new-kit-screen";
import { NewVersionScreen } from "./new-version-screen";

// What can go wrong (#1246): a partner's kit sent without their approval, or a
// new version of it sent on the approval of the one before; an item that opens
// nothing, or loses its key when it's only reworded; a kit withdrawn by one
// click, or offered to staff to change when it's someone's own.

const server = vi.hoisted(() => ({
	kit: null as unknown,
	push: vi.fn(),
	sent: vi.fn(),
}));

const CONTENT = {
	exercise: [{ key: "box_breathing", name: "Box breathing" }],
	read: [{ key: "why-we-cram", name: "Why we cram" }],
	track: [{ key: "rain", name: "Rain" }],
	xolacer: [{ key: "exam_stress", name: "Exam stress" }],
};
const need = (slug: string, active = true) => ({
	active,
	label: slug.toUpperCase(),
	slug,
	updatedAt: 1,
	updatedBy: "user_admin",
});

vi.mock("next/navigation", () => ({
	useRouter: () => ({ push: server.push }),
}));
vi.mock("convex/react", () => {
	type Ref = Parameters<typeof getFunctionName>[0];
	return {
		useConvexAuth: () => ({ isAuthenticated: true }),
		useMutation: (ref: Ref) => (args: unknown) =>
			server.sent(getFunctionName(ref), args),
		useQuery: (ref: Ref) => {
			switch (getFunctionName(ref)) {
				case "admin/kitEntry:content":
					return CONTENT;
				case "admin/kitRemixes:list":
					return { complete: true, remixes: [] };
				case "admin/kitShelf:get":
					return { needs: [need("exams"), need("sleep"), need("old", false)] };
				default:
					return server.kit;
			}
		},
	};
});

beforeEach(() => {
	server.push.mockReset();
	server.sent.mockReset();
	server.sent.mockResolvedValue({ kitId: "k1", reviewId: "r9" });
});
afterEach(cleanup);

const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => userEvent.click(button(name));
async function fill(label: string, text: string, within_ = screen) {
	const box = within_.getByLabelText(label);
	await userEvent.clear(box);
	await userEvent.click(box);
	await userEvent.paste(text);
}
async function pick(label: string, option: string, within_ = screen) {
	await userEvent.click(within_.getByRole("combobox", { name: label }));
	await userEvent.click(await screen.findByRole("option", { name: option }));
}
const itemAt = (n: number) =>
	within(screen.getByRole("group", { name: `Item ${n}` })) as typeof screen;

type Version = StaffKit["versions"][number];
const plain = (name: string): Version["items"][number] => ({
	draftedBy: "maker",
	howToTell: "",
	itemKey: `key-${name}`,
	keptFlags: [],
	kind: "plain",
	name,
	steps: ["Sit down", "Start"],
	whenToUse: "Before you sleep",
});

const staffKit = (more: Partial<StaffKit> = {}): StaffKit => ({
	canDelist: false,
	createdAt: 0,
	credit: { kind: "partner", name: "Campus Care" },
	delisting: undefined,
	id: "k1" as Id<"kits">,
	listedAt: 1,
	maker: {
		delistedAt: [],
		past: { approved: 0, changesAsked: 0, rejected: 0 },
		paused: false,
		takenDown: 0,
		type: "partner",
	},
	own: false,
	reports: [],
	reviews: [
		{
			credit: { kind: "partner", name: "Campus Care" },
			decidedAt: 3,
			decidedBy: "user_2",
			dueAt: 2,
			id: "r1" as Id<"kit_reviews">,
			partnerApproval: { approvedOn: "2026-03-02", keptAt: "Drive, folder 4" },
			state: "approved",
			submittedAt: 1,
			versionId: "v1" as Id<"kit_versions">,
		},
	],
	shelf: "listed",
	state: "listed",
	stats: {
		added: 0,
		answered: 0,
		heavier: 0,
		heavierItems: [],
		helped: 0,
		notHelped: 0,
		remixed: 0,
	},
	takedowns: [],
	takenBack: [],
	versions: [
		{
			coverKey: "fern",
			createdAt: 1,
			forWhen: "The night before",
			id: "v1" as Id<"kit_versions">,
			items: [
				{ ...plain("Breathe"), contentKey: "box_breathing", kind: "exercise" },
				plain("Pack"),
				{ ...plain("Rest"), action: { kind: "timer", minutes: 10 } },
			],
			live: true,
			name: "Exam night",
			needs: [{ label: "EXAMS", slug: "exams" }],
			number: 1,
		},
	],
	...more,
});

describe("New kit", () => {
	it("sends a team kit's items by stable key, then opens its review", async () => {
		render(<NewKitScreen />);
		await fill("Name", "Exam night");
		await fill("For when…", "The night before an exam");
		await click("EXAMS");
		expect(screen.queryByRole("button", { name: "OLD" })).toBeNull();

		await pick("What it is", "Exercise", itemAt(1));
		await pick("What it opens", "Box breathing", itemAt(1));
		await fill("When to use it", "When your chest is tight", itemAt(1));
		await pick("What it does", "Starts a timer", itemAt(2));
		await fill("Minutes", "10", itemAt(2));
		await fill("Item name", "Pack your bag", itemAt(2));
		await fill("When to use it", "Before bed", itemAt(2));
		await fill("Steps, one a line", "Pens\n\nYour ID", itemAt(2));
		await fill("Item name", "Sleep", itemAt(3));
		await fill("When to use it", "By eleven", itemAt(3));
		await click("Send to the queue");

		expect(server.sent).toHaveBeenCalledWith("admin/kitEntry:enter", {
			coverKey: "dawn",
			forWhen: "The night before an exam",
			items: [
				{
					contentKey: "box_breathing",
					draftedBy: "maker",
					howToTell: "",
					kind: "exercise",
					name: "Box breathing",
					steps: [],
					whenToUse: "When your chest is tight",
				},
				{
					action: { kind: "timer", minutes: 10 },
					draftedBy: "maker",
					howToTell: "",
					kind: "plain",
					name: "Pack your bag",
					steps: ["Pens", "Your ID"],
					whenToUse: "Before bed",
				},
				{
					draftedBy: "maker",
					howToTell: "",
					kind: "plain",
					name: "Sleep",
					steps: [],
					whenToUse: "By eleven",
				},
			],
			name: "Exam night",
			needs: ["exams"],
		});
		expect(server.push).toHaveBeenCalledWith("/kits/queue/r9");
		// Types in a whole kit: over the default five seconds on a busy machine.
	}, 20_000);

	it("says what's missing, and sends nothing until it's there", async () => {
		render(<NewKitScreen />);
		await fill("Name", "Exam night");
		await fill("For when…", "The night before an exam");
		await click("EXAMS");
		await pick("What it is", "Exercise", itemAt(1));
		await fill("Item name", "Breathe", itemAt(1));
		await fill("When to use it", "Now", itemAt(1));
		await click("Send to the queue");

		expect(screen.getByRole("alert").textContent).toBe(
			"Item 1: pick what it opens."
		);
		expect(server.sent).not.toHaveBeenCalled();
	});
});

describe("New version", () => {
	it("keeps each item's key, and needs the partner's approval of this wording", async () => {
		server.kit = staffKit();
		render(<NewVersionScreen id="k1" />);
		await fill("When to use it", "Right before you sleep", itemAt(1));
		await userEvent.click(itemAt(3).getByRole("button", { name: "Move up" }));
		await click("Send to the queue");
		expect(screen.getByRole("alert").textContent).toBe(
			"Give the day Campus Care approved this wording."
		);
		expect(server.sent).not.toHaveBeenCalled();

		await fill("Wording approved in writing by Campus Care on", "2026-05-06");
		await fill("Where the approval is kept", "Drive, folder 9");
		await click("SLEEP");
		await click("Send to the queue");

		const [name, args] = server.sent.mock.calls[0] ?? [];
		expect(name).toBe("admin/kitEntry:enterVersion");
		expect(args).toMatchObject({
			from: "v1",
			kitId: "k1",
			needs: ["exams", "sleep"],
			partner: {
				approvedOn: "2026-05-06",
				keptAt: "Drive, folder 9",
				name: "Campus Care",
				timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
			},
		});
		expect(args.items.map((item: { itemKey: string }) => item.itemKey)).toEqual(
			["key-Breathe", "key-Rest", "key-Pack"]
		);
	});
});

describe("a new version of a kit under a need hidden since", () => {
	it("shows that need, so it can be seen and dropped", async () => {
		const [last] = staffKit().versions;
		server.kit = staffKit({
			versions: last
				? [
						{
							...last,
							needs: [
								{ label: "EXAMS", slug: "exams" },
								{ hidden: true, label: "OLD", slug: "old" },
							],
						},
					]
				: [],
		});
		render(<NewVersionScreen id="k1" />);
		await fill("Wording approved in writing by Campus Care on", "2026-05-06");
		await fill("Where the approval is kept", "Drive, folder 9");
		await click("Send to the queue");
		expect(server.sent.mock.calls[0]?.[1].needs).toEqual(["exams", "old"]);

		await click("OLD (hidden)");
		await click("Send to the queue");
		expect(server.sent.mock.calls[1]?.[1].needs).toEqual(["exams"]);
	});
});

describe("an entered kit's page", () => {
	it("withdraws it only once confirmed, and shows what the partner approved", async () => {
		server.kit = staffKit();
		render(<KitScreen id="k1" />);
		expect(screen.getByText("Drive, folder 4", { exact: false })).toBeTruthy();

		await click("Withdraw");
		expect(server.sent).not.toHaveBeenCalled();
		await userEvent.click(
			within(await screen.findByRole("alertdialog")).getByRole("button", {
				name: "Withdraw it",
			})
		);
		expect(server.sent).toHaveBeenCalledWith("admin/kitEntry:withdraw", {
			kitId: "k1",
		});
	});

	it("offers neither on a kit someone made, nor a withdrawal of one already off", () => {
		server.kit = staffKit({
			credit: { firstName: "Efua", kind: "person" },
			maker: {
				...staffKit().maker,
				profileId: "p1" as Id<"emotional_profiles">,
				type: "user",
			},
		});
		render(<KitScreen id="k1" />);
		expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
		expect(screen.queryByRole("link", { name: "New version" })).toBeNull();
		cleanup();

		server.kit = staffKit({ shelf: "none", state: "withdrawn" });
		render(<KitScreen id="k1" />);
		expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
		expect(screen.getByRole("link", { name: "New version" })).toBeTruthy();
	});
});
