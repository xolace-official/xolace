// @vitest-environment edge-runtime
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import {
	asNewUser,
	asUnauthed,
	type SeededUser,
} from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";
import { seedQuoteBackgrounds } from "../test/quoteBackgrounds.helpers";

let isPlus = false;

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock(() => isPlus));

afterEach(() => {
	isPlus = false;
});

const background = (user: SeededUser) =>
	user.t.query(api.preferences.quoteBackground.get, {});

const choose = (user: SeededUser, key: string) =>
	user.t.mutation(api.preferences.quoteBackground.set, { background: key });

async function seededUser(n = 1, root = asUnauthed()) {
	if (n === 1) {
		await seedQuoteBackgrounds(root);
	}
	return asNewUser(n, root);
}

describe("preferences/quoteBackground", () => {
	describe("Xolace+ backgrounds", () => {
		it("refuses a free account, still or loop, and keeps its choice", async () => {
			const user = await seededUser();
			await choose(user, "first-light");
			await expect(choose(user, "deep-forest")).rejects.toThrow(
				"Xolace+ required"
			);
			await expect(choose(user, "quiet-lake")).rejects.toThrow(
				"Xolace+ required"
			);
			expect(await background(user)).toBe("first-light");
		});
	});
});
