// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 9, 8, 12);

beforeEach(() => vi.stubEnv("DEV_TOOLS_ENABLED", "true"));
afterEach(() => vi.unstubAllEnvs());

async function seed(
	user: SeededUser,
	daysAgo: number,
	intensity: number,
	extra: object = {}
) {
	const at = NOW - daysAgo * DAY;
	const sessionId = await seedSession(user.root, user.profileId, {
		confirmationState: "confirmed",
		createdAt: at,
		state: "completed",
		...extra,
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		createdAt: at,
		intensity,
		primaryEmotion: "anxiety",
		thematicTags: ["work", "loss"],
	});
	return sessionId;
}

const read = (user: SeededUser) =>
	user.root.query(internal.compounding.dev.steadiness, {
		now: NOW,
		profileId: user.profileId,
	});

describe("compounding/dev.steadiness", () => {
	it("skips metadata whose session was purged", async () => {
		const user = await asNewUser();
		const gone = await seed(user, 0, 5);
		await user.root.run((ctx) => ctx.db.delete("sessions", gone));
		expect((await read(user)).domains).toEqual([]);
	});
});
