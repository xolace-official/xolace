// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { asNewUser, type SeededUser } from "./harness.helpers";
import { aggregatesMock, revenuecatMock } from "./mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
let isPlus = true;
vi.mock("../revenuecat", () => revenuecatMock(() => isPlus));
beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
	isPlus = true;
});

afterEach(() => {
	vi.useRealTimers();
});

async function seedQuote(user: SeededUser, date: string) {
	return await user.root.run(async (ctx) =>
		ctx.db.insert("daily_quotes", {
			createdAt: Date.now(),
			date,
			emotionalProfileId: user.profileId,
			isPremium: false,
			text: `quote for ${date}`,
			type: "curated" as const,
		})
	);
}

const savedCount = (user: SeededUser) =>
	user.root.run(async (ctx) => {
		const profile = await ctx.db.get("emotional_profiles", user.profileId);
		return profile?.savedQuoteCount ?? 0;
	});

describe("saved quotes", () => {
	it("is Xolace+ only to save, but always free to unsave", async () => {
		const user = await asNewUser();
		const quoteId = await seedQuote(user, "2026-01-01");

		isPlus = false;
		await expect(
			user.t.mutation(api.dailyQuotes.save, { quoteId })
		).rejects.toThrow("Xolace+ required");
		expect(await savedCount(user)).toBe(0);

		isPlus = true;
		await user.t.mutation(api.dailyQuotes.save, { quoteId });
		isPlus = false;
		await user.t.mutation(api.dailyQuotes.unsave, { quoteId });
		expect(await savedCount(user)).toBe(0);
	});

	it("refuses another user's quote", async () => {
		const owner = await asNewUser();
		const other = await asNewUser(2, owner.root);
		const quoteId = await seedQuote(owner, "2026-01-01");

		await expect(
			other.t.mutation(api.dailyQuotes.save, { quoteId })
		).rejects.toThrow("Not your quote");
		expect(await savedCount(owner)).toBe(0);
	});
});
