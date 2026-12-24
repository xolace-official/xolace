import type { WorkflowId } from "@convex-dev/workflow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Doc } from "../_generated/dataModel";
import { seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";
import { resolveCardCore } from "./resolve";

vi.mock("../lib/aggregates", () => aggregatesMock());

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

async function seedCard(
	user: SeededUser,
	fields: Partial<Doc<"follow_up_cards">> = {}
) {
	const sessionId = await seedSession(user.root, user.profileId, {
		state: "completed",
	});
	return await user.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: "How's it sitting now?",
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			sessionId,
			status: "shown",
			tier: "standard",
			workflowId: "wf1" as WorkflowId,
			...fields,
		})
	);
}

const readCard = (user: SeededUser, cardId: Doc<"follow_up_cards">["_id"]) =>
	user.root.run((ctx) => ctx.db.get("follow_up_cards", cardId));

const resolve = (
	user: SeededUser,
	args: Omit<Parameters<typeof resolveCardCore>[1], "profileId">
) =>
	user.root.run((ctx) =>
		resolveCardCore(ctx, { ...args, profileId: user.profileId })
	);

describe("resolveCardCore", () => {
	it("keeps the first response and reports a later one as already resolved", async () => {
		const user = await asNewUser();
		const cardId = await seedCard(user, {
			resolvedAt: 1,
			status: "resolved",
			userResponse: "lighter",
		});

		const outcome = await resolve(user, {
			cardId,
			response: "heavier",
			source: "telegram",
		});

		expect(outcome).toBe("already_resolved");
		expect(await readCard(user, cardId)).toMatchObject({
			resolvedAt: 1,
			status: "resolved",
			userResponse: "lighter",
		});
	});

	it("never resolves another user's card", async () => {
		const owner = await asNewUser();
		const intruder = await asNewUser(2, owner.root);
		const cardId = await seedCard(owner);

		const outcome = await resolve(intruder, {
			cardId,
			response: "lighter",
			source: "app",
		});

		expect(outcome).toBe("not_found");
		expect(await readCard(owner, cardId)).toMatchObject({ status: "shown" });
	});
});
