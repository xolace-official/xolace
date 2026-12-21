// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { seedSession } from "./test/fixtures.helpers";
import { asNewUser, type SeededUser } from "./test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "./test/mocks.helpers";

vi.mock("./lib/aggregates", () => aggregatesMock());
vi.mock("./revenuecat", () => revenuecatMock(() => false));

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

describe("devTools.seedMomentCheckIn (#1249)", () => {
	it("opens a moment's check-in card, as its message would", async () => {
		const user = await asNewUser();

		const cardId = await user.t.mutation(api.devTools.seedMomentCheckIn, {});

		expect(await cardOf(user, cardId)).toMatchObject({
			anchorKind: "event",
			checkInKind: "moment",
			origin: "event_check_in",
			status: "ready",
		});
		expect(
			await user.root.run((ctx) => ctx.db.query("outreach").collect())
		).toEqual([
			expect.objectContaining({
				followUpId: cardId,
				intent: "event_check_in",
				outcome: "suppressed",
			}),
		]);
	});
});
