// @vitest-environment edge-runtime
import type { WorkflowId } from "@convex-dev/workflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { seedSession } from "./fixtures.helpers";
import { asNewUser, type SeededUser } from "./harness.helpers";
import { aggregatesMock } from "./mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());

const HOUR = 3_600_000;

async function seedCard(
	user: SeededUser,
	status: Doc<"follow_up_cards">["status"],
	hoursAgo: number
) {
	const sessionId = await seedSession(user.root, user.profileId, {
		state: "completed",
	});
	return await user.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: `${status} ${hoursAgo}h`,
			createdAt: Date.now() - hoursAgo * HOUR,
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			sessionId,
			status,
			tier: "standard",
			workflowId: `wf_${status}_${hoursAgo}` as WorkflowId,
		})
	);
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
});

afterEach(() => {
	vi.useRealTimers();
});

describe("followUps.profileOpenCards", () => {
	it("never returns another user's cards", async () => {
		const owner = await asNewUser();
		const other = await asNewUser(2, owner.root);
		await seedCard(owner, "ready", 1);

		const open = await other.t.query(api.followUps.profileOpenCards, {});

		expect(open).toEqual({ upcoming: [], waiting: [] });
	});
});

describe("followUps.listForProfilePage", () => {
	it("never returns another user's cards", async () => {
		const owner = await asNewUser();
		const other = await asNewUser(2, owner.root);
		await seedCard(owner, "resolved", 1);

		const result = await other.t.query(api.followUps.listForProfilePage, {
			paginationOpts: { cursor: null, numItems: 10 },
		});

		expect(result.page).toEqual([]);
	});
});
