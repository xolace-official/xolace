// @vitest-environment edge-runtime
/**
 * The profile's words teaser (`frequentWords`, shown as `recentWords`) holds
 * only words the memory gate lets be recited (#1075): never a crisis
 * session's, while how every session felt still counts in the emotion stats.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, ragMock } from "../test/mocks.helpers";

vi.mock("../rag", () => ragMock());
vi.mock("../lib/aggregates", () => aggregatesMock());

let user: SeededUser;
beforeEach(async () => {
	user = await asNewUser();
});

async function felt(
	words: string[],
	primaryEmotion: string,
	session: Partial<Doc<"sessions">> = {}
): Promise<Id<"sessions">> {
	const sessionId = await seedSession(user.root, user.profileId, {
		state: "completed",
		...session,
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		primaryEmotion,
		riskFlag: session.safeguardLevel === "crisis",
		userLanguageTags: words,
	});
	return sessionId;
}

const crisis = { safeguardLevel: "crisis" } as const;

async function statsAfter(sessionId: Id<"sessions">) {
	await user.root.mutation(internal.jobs.profileStats.updateAfterSession, {
		emotionalProfileId: user.profileId,
		sessionId,
	});
	return await user.root.run((ctx) =>
		ctx.db.get("emotional_profiles", user.profileId)
	);
}

describe("the words teaser after a session", () => {
	it("counts no crisis session's words, but counts how it felt", async () => {
		await felt(["hopeless"], "despair", crisis);
		await felt(["hopeless"], "despair", crisis);
		await felt(["stuck"], "anxiety");
		const last = await felt(["stuck"], "anxiety");

		const profile = await statsAfter(last);

		expect(profile?.frequentWords).toEqual([{ count: 2, word: "stuck" }]);
		expect(profile?.dominantEmotionTags).toEqual(
			expect.arrayContaining(["despair", "anxiety"])
		);
	});

	it("keeps no older list when nothing safe recurs", async () => {
		await user.root.run((ctx) =>
			ctx.db.patch("emotional_profiles", user.profileId, {
				frequentWords: [{ count: 2, word: "hopeless" }],
			})
		);
		await felt(["hopeless"], "despair", crisis);
		const last = await felt(["hopeless"], "despair", crisis);

		const profile = await statsAfter(last);

		expect(profile?.frequentWords).toBeUndefined();
	});
});
