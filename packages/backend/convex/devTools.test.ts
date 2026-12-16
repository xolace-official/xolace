// @vitest-environment edge-runtime
/**
 * devTools.seedFollowUpCard: the E2E flows seed a check-in for a brand-new
 * `reset=1` user, who has no session yet. Failure modes: throwing for that
 * user, or seeding a second session for one who already has one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { seedSession } from "./test/fixtures.helpers";
import { asNewUser, type SeededUser } from "./test/harness.helpers";
import { aggregatesMock } from "./test/mocks.helpers";

vi.mock("./lib/aggregates", () => aggregatesMock());

beforeEach(() => vi.stubEnv("DEV_TOOLS_ENABLED", "true"));
afterEach(() => vi.unstubAllEnvs());

const sessionsOf = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);

const cardOf = (user: SeededUser, id: Id<"follow_up_cards">) =>
	user.root.run((ctx) => ctx.db.get("follow_up_cards", id));
const seed = (user: SeededUser) =>
	user.t.mutation(api.devTools.seedFollowUpCard, { tier: "standard" });

describe("devTools.seedFollowUpCard", () => {
	it("gives a user with no session a completed one to attach the card to", async () => {
		const user = await asNewUser();

		const cardId = await seed(user);

		const sessions = await sessionsOf(user);
		expect(sessions).toHaveLength(1);
		expect(sessions[0]).toMatchObject({ state: "completed" });
		expect(await cardOf(user, cardId)).toMatchObject({
			sessionId: sessions[0]?._id,
			status: "ready",
		});
	});

	it("attaches the card to the newest session a user already has", async () => {
		const user = await asNewUser();
		await seedSession(user.root, user.profileId, { createdAt: 1 });
		const newest = await seedSession(user.root, user.profileId, {
			createdAt: 2,
		});

		const cardId = await seed(user);

		expect(await sessionsOf(user)).toHaveLength(2);
		expect(await cardOf(user, cardId)).toMatchObject({ sessionId: newest });
	});
});
