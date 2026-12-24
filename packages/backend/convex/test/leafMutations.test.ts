// @vitest-environment edge-runtime
import { describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { classificationArgs, seedSession } from "./fixtures.helpers";
import { asNewUser, type SeededUser } from "./harness.helpers";
import { aggregatesMock } from "./mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());

const readMetadata = (user: SeededUser, sessionId: Id<"sessions">) =>
	user.root.run((ctx) =>
		ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
			.collect()
	);

const readSession = (user: SeededUser, sessionId: Id<"sessions">) =>
	user.root.run((ctx) => ctx.db.get("sessions", sessionId));

describe("emotionalMetadata.store", () => {
	it("upserts — a pipeline retry leaves one row per session", async () => {
		const user = await asNewUser();
		const sessionId = await seedSession(user.root, user.profileId);
		const args = classificationArgs({
			emotionalProfileId: user.profileId,
			sessionId,
		});

		await user.root.mutation(internal.emotionalMetadata.store, args);
		await user.root.mutation(internal.emotionalMetadata.store, {
			...args,
			intensity: 9,
			primaryEmotion: "grief",
		});

		const rows = await readMetadata(user, sessionId);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ intensity: 9, primaryEmotion: "grief" });
		expect(rows[0].suggestedSpecialty).toBe("burnout");
	});

	it("drops a retained suggestion when re-classified as crisis", async () => {
		const user = await asNewUser();
		const sessionId = await seedSession(user.root, user.profileId);
		const args = classificationArgs({
			emotionalProfileId: user.profileId,
			sessionId,
		});

		await user.root.mutation(internal.emotionalMetadata.store, args);
		expect((await readMetadata(user, sessionId))[0].suggestedSpecialty).toBe(
			"burnout"
		);

		await user.root.mutation(internal.emotionalMetadata.store, {
			...args,
			riskFlag: true,
			safeguardLevel: "crisis",
		});

		const [row] = await readMetadata(user, sessionId);
		expect(row.suggestedSpecialty).toBeUndefined();
		expect(row.safeguardLevel).toBe("crisis");
	});
});

describe("sessions.failSession", () => {
	it("does not overwrite a session that already left processing", async () => {
		const user = await asNewUser();
		const sessionId = await seedSession(user.root, user.profileId, {
			state: "mirror_delivered",
		});

		await user.root.mutation(internal.sessions.failSession, {
			errorMessage: "late failure",
			sessionId,
		});

		const session = await readSession(user, sessionId);
		expect(session?.state).toBe("mirror_delivered");
		expect(session?.errorMessage).toBeUndefined();
	});
});

describe("escalation.create", () => {
	const event = {
		actionTaken: "crisis_line_presented" as const,
		triggerConfidence: 0.92,
		triggerEvidence: "explicit_crisis_language at high confidence",
		triggerType: "explicit_crisis_language" as const,
	};

	it("writes the event unreviewed and flags its session", async () => {
		const user = await asNewUser();
		const sessionId = await seedSession(user.root, user.profileId);
		const before = (await readSession(user, sessionId)) as Doc<"sessions">;

		const eventId = await user.root.mutation(
			internal.escalation.events.create,
			{
				emotionalProfileId: user.profileId,
				sessionId,
				...event,
				resourcesPresented: [
					{
						label: "Crisis line",
						priority: 1,
						source: "crisis_line",
						type: "phone",
						value: "988",
					},
				],
			}
		);

		const stored = await user.root.run((ctx) =>
			ctx.db.get("escalation_events", eventId)
		);
		expect(stored).toMatchObject({
			emotionalProfileId: user.profileId,
			sessionId,
			...event,
			reviewedByHuman: false,
		});
		expect(stored?.createdAt).toBeGreaterThan(0);

		const session = await readSession(user, sessionId);
		expect(session?.escalationTriggered).toBe(true);
		expect(session?.updatedAt).toBeGreaterThanOrEqual(before.updatedAt);
	});
});
