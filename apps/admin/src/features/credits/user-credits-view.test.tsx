import { cleanup, render, screen } from "@testing-library/react";
import type { Id } from "@xolace/backend/dataModel";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { UserCredits } from "./types";
import { UserCreditsView } from "./user-credits-view";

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

function setup(data: UserCredits = DATA) {
	render(
		<UserCreditsView
			data={data}
			onGrant={vi.fn(async () => true)}
			pieces={[]}
		/>
	);
}

const section = (name: string) => screen.getByRole("region", { name });

describe("UserCreditsView", () => {
	it("shows each balance with its talk minutes", () => {
		setup();
		expect(section("Balance").textContent).toContain(
			"1,800 credits · 30 talk minutes"
		);
		expect(section("Balance").textContent).toContain(
			"600 credits · 10 talk minutes"
		);
	});
});
