import { cleanup, render, screen, within } from "@testing-library/react";
import type { Id } from "@xolace/backend/dataModel";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { MakerPiece, UserCredits } from "./types";
import { UserCreditsView } from "./user-credits-view";

const FLAGGED = /Flagged for repeated refunds/;
const GOODWILL_ROW = /Goodwill.*\+600 · 10 talk minutes/;
const REFUND_ROW = /Pack refunded.*−240 · 4 talk minutes/;
const TALK_ROW = /Talk.*In progress.*−120 · 2 talk minutes/;
const FREE_TALK_ROW = /Talk.*Not charged.*0 · no talk minutes/;

afterEach(cleanup);

const OCT_21 = Date.UTC(2026, 9, 21, 12);
const PROFILE = "profile_1" as Id<"emotional_profiles">;

const DATA: UserCredits = {
	activity: [
		{ at: OCT_21, credits: 600, id: "a", kind: "goodwill", pending: false },
		{ at: OCT_21, credits: -240, id: "b", kind: "packRefund", pending: false },
		{ at: OCT_21, credits: -120, id: "c", kind: "talk", pending: true },
		{ at: OCT_21, credits: 0, id: "d", kind: "talk", pending: false },
	],
	balance: {
		allotted: 1800,
		purchased: 600,
		refillsOn: "2026-11-01",
		settling: false,
		total: 2400,
	},
	clerkUserId: "user_abc",
	flaggedAt: OCT_21,
	goodwillGrants: [
		{
			_id: "g1" as Id<"credit_goodwill_grants">,
			adminClerkUserId: "user_staff",
			createdAt: OCT_21,
			credits: 600,
			reason: "Talk dropped twice",
		},
	],
	packGrants: [
		{
			credits: 240,
			grantedAt: OCT_21,
			productId: "xolace_credits_240",
			refunded: true,
			source: "webhook",
			transactionId: "txn_1",
		},
	],
	packRefunds: [
		{
			productId: "xolace_credits_240",
			refundedAt: OCT_21,
			requested: 240,
			takenBack: 180,
			transactionId: "txn_1",
		},
	],
	profileId: PROFILE,
	tier: "plus",
};

const PIECES: MakerPiece[] = [
	{
		durationMs: 58_400,
		lengthS: 60,
		madeAt: OCT_21,
		modelId: "music_v2_5",
		origin: "kindling",
		pieceId: "piece_1" as Id<"pieces">,
		price: 100,
		state: "ready",
		title: "Morning Glass",
	},
	{
		durationMs: 30_000,
		lengthS: 30,
		madeAt: OCT_21,
		modelId: "music_v2_5",
		origin: "make",
		pieceId: "piece_2" as Id<"pieces">,
		price: 50,
		state: "ready",
		title: null,
	},
];

function setup(
	data: UserCredits = DATA,
	{ pieces = PIECES }: { pieces?: MakerPiece[] | "loading" } = {}
) {
	render(
		<UserCreditsView
			data={data}
			onGrant={vi.fn(async () => true)}
			pieces={pieces === "loading" ? undefined : pieces}
		/>
	);
}

const section = (name: string) => screen.getByRole("region", { name });

describe("UserCreditsView", () => {
	it("shows each balance with its talk minutes, the tier and who it is", () => {
		setup();
		expect(section("Balance").textContent).toContain(
			"1,800 credits · 30 talk minutes"
		);
		expect(section("Balance").textContent).toContain(
			"600 credits · 10 talk minutes"
		);
		expect(section("Balance").textContent).toContain("Refills 1 Nov 2026");
		expect(screen.getByText("Xolace+")).toBeTruthy();
		expect(screen.getByText("user_abc")).toBeTruthy();
		expect(screen.getByText(PROFILE)).toBeTruthy();
	});

	it("flags repeated refunds, and says nothing when not flagged", () => {
		setup();
		expect(screen.getByText(FLAGGED)).toBeTruthy();
		cleanup();
		setup({ ...DATA, flaggedAt: null });
		expect(screen.queryByText(FLAGGED)).toBeNull();
	});

	it("lists the activity signed, with minutes, and marks a talk that cost nothing", () => {
		setup();
		const rows = within(section("Activity")).getAllByRole("row").slice(1);
		expect(rows.map((r) => r.textContent)).toEqual([
			expect.stringMatching(GOODWILL_ROW),
			expect.stringMatching(REFUND_ROW),
			expect.stringMatching(TALK_ROW),
			expect.stringMatching(FREE_TALK_ROW),
		]);
	});

	it("shows refunds with what was asked back and what was taken", () => {
		setup();
		const [refund] = within(section("Refunded packs"))
			.getAllByRole("row")
			.slice(1);
		expect(refund?.textContent).toContain("240 credits · 4 talk minutes");
		expect(refund?.textContent).toContain("180 credits · 3 talk minutes");
		expect(within(section("Credit packs")).getByText("Refunded")).toBeTruthy();
	});

	it("marks a refund that was a gift's", () => {
		const [refund] = DATA.packRefunds;
		setup({
			...DATA,
			packRefunds: [
				{
					...(refund as UserCredits["packRefunds"][number]),
					giftId: "gift_1" as Id<"gifts">,
				},
			],
		});
		expect(within(section("Refunded packs")).getByText("Gift")).toBeTruthy();
		cleanup();
		setup();
		expect(within(section("Refunded packs")).queryByText("Gift")).toBeNull();
	});

	it("shows goodwill grants with their reason and the staff who gave them", () => {
		setup();
		const grants = section("Goodwill grants");
		expect(grants.textContent).toContain("Talk dropped twice");
		expect(grants.textContent).toContain("user_staff");
	});

	it("lists the maker's ready pieces with their facts and titles", () => {
		setup();
		const rows = within(section("Pieces"))
			.getAllByRole("row")
			.slice(1)
			.map((r) => [...r.querySelectorAll("td")].map((c) => c.textContent));
		expect(rows).toEqual([
			[
				expect.stringContaining("21 Oct 2026"),
				"Morning Glass",
				"1 min",
				"0:58",
				"100 credits · 1 talk minute",
				"Ready",
				"Kindling",
				"music_v2_5",
			],
			[
				expect.stringContaining("21 Oct 2026"),
				"Untitled",
				"30 s",
				"0:30",
				"50 credits · under a talk minute",
				"Ready",
				"Make tab",
				"music_v2_5",
			],
		]);
	});

	it("says the pieces are loading, then that there are none", () => {
		setup(DATA, { pieces: "loading" });
		expect(
			within(section("Pieces")).getByText("Reading their pieces…")
		).toBeTruthy();
		cleanup();
		setup(DATA, { pieces: [] });
		expect(within(section("Pieces")).getByText("No pieces.")).toBeTruthy();
	});

	it("says when a list is empty", () => {
		setup({ ...DATA, packRefunds: [] });
		expect(
			within(section("Refunded packs")).getByText("No refunded packs.")
		).toBeTruthy();
	});
});
