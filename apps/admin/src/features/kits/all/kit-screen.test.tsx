import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { type FunctionReturnType, getFunctionName } from "convex/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KitScreen } from "./kit-screen";
import type { StaffKit } from "./kits-model";

// What can go wrong (#1244): a decision lost among the tries its maker took
// back, or a kit staff may have read shown as never sent. And (#1247) a kit
// taken off or put back in one click, or while a report of it waits. And (#1248)
// a kit gone from everyone's copies by a slip, which nothing undoes.

const server = vi.hoisted(() => ({
	kit: null as unknown,
	remixes: undefined as unknown,
	sent: [] as unknown[],
}));
vi.mock("convex/react", () => ({
	useConvexAuth: () => ({ isAuthenticated: true }),
	useMutation:
		(fn: Parameters<typeof getFunctionName>[0]) => (args: unknown) => {
			server.sent.push([getFunctionName(fn), args]);
			return Promise.resolve({ reportOpen: false });
		},
	useQuery: (fn: Parameters<typeof getFunctionName>[0]) =>
		getFunctionName(fn) === "admin/kitRemixes:list"
			? server.remixes
			: server.kit,
}));

afterEach(() => {
	cleanup();
	server.remixes = undefined;
	server.sent.length = 0;
});

const REPORTED = /Reported 2 times/;
const DELISTED_AMAS = /Delisted · .*Ama/;
const NAME_FIELD = /Type the kit's name/;

type Review = StaffKit["reviews"][number];

const review = (id: string, more: Partial<Review> = {}): Review => ({
	dueAt: 2,
	id: id as Id<"kit_reviews">,
	state: "taken_back",
	submittedAt: 1,
	versionId: "v1" as Id<"kit_versions">,
	...more,
});

function renderKit(sent: Partial<StaffKit>) {
	server.kit = {
		canDelist: false,
		createdAt: 0,
		credit: undefined,
		delisting: undefined,
		id: "k1" as Id<"kits">,
		listedAt: undefined,
		maker: {
			delistedAt: [],
			past: { approved: 0, changesAsked: 0, rejected: 0 },
			paused: false,
			takenDown: 0,
			type: "user",
		},
		own: false,
		reports: [],
		reviews: [],
		shelf: "none",
		state: "taken_back",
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
		versions: [],
		...sent,
	} satisfies StaffKit;
	render(<KitScreen id="k1" />);
}

const folded = () => screen.queryByRole("group") as HTMLDetailsElement | null;

describe("a kit's reviews", () => {
	it("keep the decision in sight, with the tries taken back folded under it", async () => {
		renderKit({
			reviews: [
				review("r1", { decidedAt: 3, decidedBy: "user_1", state: "rejected" }),
			],
			takenBack: [review("r2"), review("r3")],
		});

		const list = folded() as HTMLDetailsElement;
		expect(list.open).toBe(false);
		expect(list.contains(screen.getByText("Rejected"))).toBe(false);

		await userEvent.click(screen.getByText("Taken back by its maker 2 times"));
		expect(list.open).toBe(true);
		expect(within(list).getAllByText("Sent", { exact: false })).toHaveLength(2);
	});

	it("say a kit was taken back, not that it was never sent, when that's all there is", () => {
		renderKit({ reviews: [], takenBack: [review("r2")] });

		expect(screen.getByText("Taken back by its maker once")).toBeTruthy();
		expect(screen.queryByText("Never sent", { exact: false })).toBeNull();
	});

	it("say when there may be more than are listed, and show no list with none", () => {
		renderKit({
			reviews: [],
			takenBack: Array.from({ length: 50 }, (_, at) => review(`r${at}`)),
		});
		expect(
			screen.getByText("Taken back by its maker 50 or more times")
		).toBeTruthy();
		cleanup();

		renderKit({ reviews: [], takenBack: [] });
		expect(folded()).toBeNull();
		expect(screen.getByText("Never sent", { exact: false })).toBeTruthy();
	});
});

describe("taking a kit off the shelf, and putting it back", () => {
	const DELISTING = { at: 1, from: "listed", reason: "fasting" } as const;
	const pressed = (name: string) =>
		userEvent.click(screen.getByRole("button", { name }));

	it("asks for a reason to delist, and to confirm a relisting", async () => {
		renderKit({ canDelist: true, shelf: "listed", state: "listed" });
		await pressed("Delist");
		const confirm = screen.getByRole("button", { name: "Delist it" });
		expect(confirm.hasAttribute("disabled")).toBe(true);
		await userEvent.click(screen.getByRole("combobox", { name: "Reason" }));
		await userEvent.click(
			await screen.findByRole("option", {
				name: "It's about fasting or eating less",
			})
		);
		await userEvent.click(confirm);
		cleanup();

		renderKit({ delisting: DELISTING, shelf: "delisted", state: "delisted" });
		await pressed("Relist");
		await pressed("Relist it");

		expect(server.sent).toEqual([
			[
				"admin/kitReports:delist",
				{ kitId: "k1", note: undefined, reason: "fasting" },
			],
			["admin/kitReports:relist", { kitId: "k1" }],
		]);
	});

	it("waits for the report to be decided", () => {
		renderKit({
			delisting: { at: 1, from: "listed" },
			reports: [
				{
					decidedAt: undefined,
					decidedBy: undefined,
					dueAt: 2,
					id: "c1" as Id<"kit_report_cases">,
					kitId: "k1" as Id<"kits">,
					openedAt: 1,
					reports: 2,
					serious: true,
					state: "open",
				},
			],
			shelf: "delisted",
			state: "delisted",
		});
		expect(screen.queryByRole("button")).toBeNull();
		expect(
			screen.getByRole("link", { name: REPORTED }).getAttribute("href")
		).toBe("/kits/reports/c1");
	});
});

describe("a maker's pause", () => {
	const maker = (more: Partial<StaffKit["maker"]>): StaffKit["maker"] => ({
		delistedAt: [],
		past: { approved: 0, changesAsked: 0, rejected: 0 },
		paused: true,
		profileId: "p1" as Id<"emotional_profiles">,
		takenDown: 0,
		type: "user",
		...more,
	});

	it("can be kept by hand only when the delistings gave it", async () => {
		renderKit({ maker: maker({ pausedFor: "delistings" }) });
		await userEvent.click(
			screen.getByRole("button", { name: "Keep them paused" })
		);
		await userEvent.click(
			screen.getByRole("button", { name: "Keep the pause" })
		);
		expect(server.sent).toEqual([
			["admin/kitTakedowns:pause", { kitId: "k1" }],
		]);
		cleanup();

		renderKit({ maker: maker({}) });
		expect(
			screen.getAllByRole("button").map(({ textContent }) => textContent)
		).not.toContain("Keep them paused");
		expect(screen.getByRole("button", { name: "Lift the pause" })).toBeTruthy();
	});
});

describe("taking a kit down", () => {
	const VERSION: StaffKit["versions"][number] = {
		coverKey: "ember",
		createdAt: 1,
		forWhen: "The night before an exam",
		id: "v1" as Id<"kit_versions">,
		items: ["Walk", "Fast"].map((name) => ({
			draftedBy: "maker",
			howToTell: "",
			itemKey: name.toLowerCase(),
			keptFlags: [],
			kind: "plain",
			name,
			steps: [],
			whenToUse: "",
		})),
		live: true,
		name: "Exam night",
		needs: [],
		number: 1,
	};
	const pick = async (field: string, option: string) => {
		await userEvent.click(screen.getByRole("combobox", { name: field }));
		await userEvent.click(await screen.findByRole("option", { name: option }));
	};
	const nameField = () => screen.getByRole("textbox", { name: NAME_FIELD });
	const confirm = (name: string) => screen.getByRole("button", { name });
	const LAW = "It's against the law, or helps someone break it";

	it("stays disabled until a reason is picked and the kit's name typed", async () => {
		renderKit({ shelf: "listed", state: "listed", versions: [VERSION] });
		await userEvent.click(confirm("Take down"));
		const go = confirm("Take the kit down");
		await userEvent.type(nameField(), "Exam night");
		expect(go.hasAttribute("disabled")).toBe(true);
		await pick("Reason", LAW);
		expect(go.hasAttribute("disabled")).toBe(false);
		await userEvent.clear(nameField());
		await userEvent.type(nameField(), "Exam");
		expect(go.hasAttribute("disabled")).toBe(true);
		await userEvent.type(nameField(), " night");
		await userEvent.click(go);

		expect(server.sent).toEqual([
			[
				"admin/kitTakedowns:takeDown",
				{
					caseId: undefined,
					itemKey: undefined,
					kitId: "k1",
					note: undefined,
					reason: "illegal",
				},
			],
		]);
	});

	it("can take one item, behind the kit's name too", async () => {
		renderKit({ shelf: "listed", state: "listed", versions: [VERSION] });
		await userEvent.click(confirm("Take down"));
		await pick("What to take down", "Only “Fast”");
		await pick("Reason", LAW);
		const go = confirm("Take the item down");
		expect(go.hasAttribute("disabled")).toBe(true);
		await userEvent.type(nameField(), "Exam night");
		await userEvent.click(go);

		expect(server.sent).toMatchObject([
			["admin/kitTakedowns:takeDown", { itemKey: "fast", kitId: "k1" }],
		]);
	});

	it.each([
		["whoever made or entered it", { own: true, shelf: "listed" as const }],
		["anyone, for a kit already down", { shelf: "taken_down" as const }],
	])("isn't offered to %s", (_, more) => {
		renderKit({ versions: [VERSION], ...more });
		expect(screen.queryByRole("button", { name: "Take down" })).toBeNull();
	});
});

describe("the kits made from a kit", () => {
	// What can go wrong (#1248): a remix that still has what was taken down,
	// and nobody on the team knows it exists.
	it("link to each one's page, and mark one others can still get it from", () => {
		server.remixes = {
			complete: false,
			remixes: [
				{
					carries: true,
					credit: { firstName: "Ama", kind: "person" },
					direct: true,
					id: "k2" as Id<"kits">,
					makerType: "user",
					name: "My exam night",
					state: "delisted",
				},
				{
					direct: false,
					id: "k3" as Id<"kits">,
					makerType: "user",
					name: "Exam morning",
					state: "listed",
				},
			],
		} satisfies FunctionReturnType<typeof api.admin.kitRemixes.list>;
		renderKit({});

		const row = (name: string) => {
			const item = screen.getByRole("link", { name }).closest("li");
			if (!item) {
				throw new Error("not listed");
			}
			return item;
		};
		const [first, second] = [row("My exam night"), row("Exam morning")];
		expect(
			within(first)
				.getByRole("link", { name: "My exam night" })
				.getAttribute("href")
		).toBe("/kits/k2");
		expect(within(first).getByText("Has what was taken down")).toBeTruthy();
		expect(within(first).getByText(DELISTED_AMAS)).toBeTruthy();
		expect(within(second).queryByText("Has what was taken down")).toBeNull();
		expect(
			within(second).getByText("from a kit made from it", { exact: false })
		).toBeTruthy();
		expect(
			screen.getByText("only the newest show", { exact: false })
		).toBeTruthy();
	});

	it("show nothing for a kit nobody made one from", () => {
		server.remixes = { complete: true, remixes: [] };
		renderKit({});

		expect(screen.queryByText("Kits made from it")).toBeNull();
	});

	it("say so when none were found but not every kit could be looked at", () => {
		server.remixes = { complete: false, remixes: [] };
		renderKit({});

		expect(screen.getByText("Kits made from it")).toBeTruthy();
		expect(
			screen.getByText("there may be some", { exact: false })
		).toBeTruthy();
		expect(
			screen.queryByText("only the newest show", { exact: false })
		).toBeNull();
	});
});
