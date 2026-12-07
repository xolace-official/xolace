import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Id } from "@xolace/backend/dataModel";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type AdminGift, GiftTable } from "./gift-table";

const CANCEL = /^cancel$/i;
const CANCEL_GIFT = /cancel gift$/i;
const NOT_A_REFUND = /doesn't refund the giver/i;

afterEach(cleanup);

const DEC_7 = Date.UTC(2026, 11, 7, 12);
const GIVER = "profile_giver" as Id<"emotional_profiles">;
const CLAIMER = "profile_claimer" as Id<"emotional_profiles">;

const gift = (over: Partial<AdminGift> = {}): AdminGift => ({
	_id: `gift_${over.code ?? "1"}` as Id<"gifts">,
	code: "K7QX-29PM",
	createdAt: DEC_7,
	credits: 240,
	giverProfileId: GIVER,
	kind: "credits",
	noted: false,
	productId: "xolace_gift_credits_240",
	signed: false,
	source: "webhook",
	status: "unclaimed",
	transactionId: "txn_1",
	...over,
});

function setup(gifts: AdminGift[]) {
	const onCancel = vi.fn(async (_: AdminGift) => true);
	render(<GiftTable empty="No gifts." gifts={gifts} onCancel={onCancel} />);
	return { onCancel, user: userEvent.setup() };
}

const rows = () => screen.getAllByRole("row").slice(1);

describe("GiftTable", () => {
	it("shows a gift's size, status, giver, claimer and store transaction", () => {
		setup([
			gift({
				claimedAt: DEC_7,
				claimerProfileId: CLAIMER,
				refundedAt: DEC_7,
				signed: true,
				status: "claimed",
			}),
		]);
		const [row] = rows();
		const text = row?.textContent ?? "";
		expect(text).toContain("240 credits");
		expect(text).toContain("Signed");
		expect(text).toContain("Claimed");
		expect(text).toContain("Refunded");
		expect(text).toContain("txn_1");
		expect(
			within(row as HTMLElement)
				.getByRole("link", { name: CLAIMER })
				.getAttribute("href")
		).toBe(`/credits?user=${CLAIMER}`);
		expect(within(row as HTMLElement).queryByRole("button")).toBeNull();
	});

	it("shows a Plus month held for its claimer, its grant, and no cancel", () => {
		setup([
			gift({
				claimerProfileId: CLAIMER,
				credits: undefined,
				kind: "plus_month",
				plusGrant: { endsAt: DEC_7, state: "trying" },
			}),
		]);
		const [row] = rows();
		expect(row?.textContent).toContain("1 month of Xolace+");
		expect(row?.textContent).toContain("Held for its claimer");
		expect(row?.textContent).toContain("Being granted");
		expect(within(row as HTMLElement).queryByRole("button")).toBeNull();
	});

	it("says a gift's giver deleted their account", () => {
		setup([gift({ giverProfileId: undefined })]);
		expect(rows()[0]?.textContent).toContain("Deleted");
	});

	it("cancels an unclaimed gift only after the confirm, which says it isn't a refund", async () => {
		const { onCancel, user } = setup([gift()]);

		await user.click(screen.getByRole("button", { name: CANCEL }));
		const dialog = await screen.findByRole("alertdialog");
		expect(dialog.textContent).toMatch(NOT_A_REFUND);
		expect(onCancel).not.toHaveBeenCalled();

		await user.click(within(dialog).getByRole("button", { name: CANCEL_GIFT }));
		expect(onCancel).toHaveBeenCalledWith(
			expect.objectContaining({ code: "K7QX-29PM" })
		);
	});

	it("shows who cancelled a cancelled gift, with no cancel button", () => {
		setup([
			gift({
				cancelledAt: DEC_7,
				cancelledBy: "user_staff",
				status: "cancelled",
			}),
		]);
		const [row] = rows();
		expect(row?.textContent).toContain("Cancelled");
		expect(row?.textContent).toContain("user_staff");
		expect(within(row as HTMLElement).queryByRole("button")).toBeNull();
	});
});
