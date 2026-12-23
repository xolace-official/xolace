import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Id } from "@xolace/backend/dataModel";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KitScreen } from "./kit-screen";
import type { StaffKit } from "./kits-model";

// What can go wrong (#1244): a decision lost among the tries its maker took
// back, or a kit staff may have read shown as never sent.

const server = vi.hoisted(() => ({ kit: null as unknown }));
vi.mock("convex/react", () => ({
	useConvexAuth: () => ({ isAuthenticated: true }),
	useQuery: () => server.kit,
}));

afterEach(cleanup);

type Review = StaffKit["reviews"][number];

const review = (id: string, more: Partial<Review> = {}): Review => ({
	dueAt: 2,
	id: id as Id<"kit_reviews">,
	state: "taken_back",
	submittedAt: 1,
	versionId: "v1" as Id<"kit_versions">,
	...more,
});

function renderKit(sent: Pick<StaffKit, "reviews" | "takenBack">) {
	server.kit = {
		createdAt: 0,
		credit: undefined,
		id: "k1" as Id<"kits">,
		listedAt: undefined,
		maker: {
			delisted: 0,
			past: { approved: 0, changesAsked: 0, rejected: 0 },
			paused: false,
			takenDown: 0,
			type: "user",
		},
		shelf: "none",
		state: "taken_back",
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
