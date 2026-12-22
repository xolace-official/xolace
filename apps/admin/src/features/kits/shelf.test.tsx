import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Id } from "@xolace/backend/dataModel";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NeedsCard } from "./needs-card";
import { OrderCard } from "./order-card";
import { SeasonCard } from "./season-card";
import { SectionCard } from "./section-card";
import { inDraftOrder, type Need, type ShelfKit } from "./shelf-model";

// What can go wrong (#1237): an order being edited loses a kit listed
// meanwhile; a kit no chip leads to goes unnoticed; a re-tag is sent with no
// need, or silently drops a hidden one; a pick saves something other than
// what's on screen.

afterEach(cleanup);

const need = (slug: string, more: Partial<Need> = {}): Need => ({
	active: true,
	label: slug.toUpperCase(),
	slug,
	updatedAt: 1,
	updatedBy: "user_admin",
	...more,
});
const kit = (name: string, more: Partial<ShelfKit> = {}): ShelfKit => ({
	id: `kit_${name}` as Id<"kits">,
	makerType: "team",
	name,
	needs: ["exams"],
	placed: true,
	...more,
});

const NEEDS = [
	need("exams"),
	need("sleep"),
	need("money"),
	need("breakup"),
	need("old", { active: false }),
];

describe("inDraftOrder", () => {
	it("drops a row that left and puts one that joined last", () => {
		const rows = ["a", "new", "b"].map((id) => ({ id }));
		expect(
			inDraftOrder(rows, ["b", "gone", "a"], (row) => row.id).map((r) => r.id)
		).toEqual(["b", "a", "new"]);
	});
});

describe("OrderCard", () => {
	const renderOrder = (kits: ShelfKit[], onRetag = vi.fn(async () => true)) => {
		render(
			<OrderCard
				kits={kits}
				needs={NEEDS}
				onRetag={onRetag}
				onSave={vi.fn(async () => true)}
			/>
		);
		return onRetag;
	};

	it("flags a kit under no visible need, and one with no place yet", () => {
		renderOrder([kit("Exam night", { needs: ["old"], placed: false })]);
		expect(screen.getByText("Under no need")).toBeTruthy();
		expect(screen.getByText("Not placed yet")).toBeTruthy();
	});

	it("re-tags within 1 to 3 needs, keeping a hidden one it has", async () => {
		const onRetag = renderOrder([kit("Exam night", { needs: ["old"] })]);
		await userEvent.click(
			screen.getByRole("button", { name: "Change needs of Exam night" })
		);
		const dialog = within(screen.getByRole("dialog"));
		const save = dialog.getByRole("button", { name: "Save needs" });
		const old = dialog.getByRole("button", { name: "OLD (hidden)" });
		expect(old.getAttribute("aria-pressed")).toBe("true");

		await userEvent.click(old);
		expect(dialog.getByText("Pick 1 to 3 needs.")).toBeTruthy();
		expect(save.hasAttribute("disabled")).toBe(true);

		await userEvent.click(old);
		await userEvent.click(dialog.getByRole("button", { name: "SLEEP" }));
		await userEvent.click(save);
		expect(onRetag).toHaveBeenCalledWith(
			expect.objectContaining({ name: "Exam night" }),
			["old", "sleep"]
		);
	});
});

describe("SeasonCard", () => {
	const pick = async (name: string) => {
		await userEvent.click(
			screen.getByRole("combobox", {
				name: "Add a kit to the season's pick",
			})
		);
		await userEvent.click(await screen.findByRole("option", { name }));
	};

	it("saves the pick as it stands, with a kit off the shelf marked", async () => {
		const onSave = vi.fn(async () => true);
		const [a, b] = [kit("A"), kit("B")];
		render(
			<SeasonCard
				onSave={onSave}
				shelf={{
					kits: [a, b],
					season: {
						kits: [
							{ id: a.id, name: "A", onShelf: true },
							{ id: "kit_gone" as Id<"kits">, name: "Gone", onShelf: false },
						],
					},
					section: null,
				}}
			/>
		);
		expect(screen.getByText("Off the shelf")).toBeTruthy();

		await pick("B");
		await userEvent.click(screen.getByRole("button", { name: "Remove Gone" }));
		await userEvent.click(screen.getByRole("button", { name: "Save pick" }));
		expect(onSave).toHaveBeenCalledWith([a.id, b.id]);
	});

	it("drops a kit that leaves the shelf before the pick is saved", async () => {
		const onSave = vi.fn(async () => true);
		const [a, b] = [kit("A"), kit("B")];
		const card = (kits: ShelfKit[]) => (
			<SeasonCard
				onSave={onSave}
				shelf={{ kits, season: { kits: [] }, section: null }}
			/>
		);
		const { rerender } = render(card([a, b]));
		await pick("A");
		await pick("B");
		rerender(card([b]));
		await userEvent.click(screen.getByRole("button", { name: "Save pick" }));
		expect(onSave).toHaveBeenCalledWith([b.id]);
	});
});

describe("SectionCard", () => {
	it("keeps what's typed when another admin saves meanwhile", async () => {
		const section = (title: string) => ({
			change: { at: 1, by: "user_admin" },
			line: "What helps",
			title,
		});
		const onSave = vi.fn(async () => true);
		const { rerender } = render(
			<SectionCard onSave={onSave} section={section("Kits")} />
		);
		await userEvent.type(screen.getByLabelText("Title"), " for exams");
		rerender(<SectionCard onSave={onSave} section={section("Theirs")} />);
		await userEvent.click(screen.getByRole("button", { name: "Save section" }));
		expect(onSave).toHaveBeenCalledWith({
			line: "What helps",
			title: "Kits for exams",
		});
	});
});

describe("NeedsCard", () => {
	const actions = () => ({
		onAdd: vi.fn(async () => true),
		onOrder: vi.fn(async () => true),
		onRename: vi.fn(async () => true),
		onShow: vi.fn(async () => true),
	});

	it("hides a need and renames one", async () => {
		const act = actions();
		render(<NeedsCard needs={NEEDS} {...act} />);
		await userEvent.click(
			screen.getByRole("switch", { name: "Show EXAMS on the shelf" })
		);
		expect(act.onShow).toHaveBeenCalledWith(NEEDS[0], false);

		await userEvent.click(screen.getByRole("button", { name: "Rename SLEEP" }));
		const label = screen.getByLabelText("Label");
		await userEvent.clear(label);
		await userEvent.type(label, " Can't sleep ");
		await userEvent.click(screen.getByRole("button", { name: "Rename" }));
		expect(act.onRename).toHaveBeenCalledWith(NEEDS[1], "Can't sleep");
	});

	it("says no one can make a kit while no need shows", () => {
		render(
			<NeedsCard needs={[need("old", { active: false })]} {...actions()} />
		);
		expect(screen.getByText("No need shows")).toBeTruthy();
	});
});
